"""Regression tests for the portable 5.2 CLI. Only synthetic feedback is used."""
import json
from pathlib import Path
import shutil
import sys
import subprocess
import tempfile

ROOT=Path(__file__).resolve().parents[1]


def verify(browser=False):
    with tempfile.TemporaryDirectory() as tmp:
        base=Path(tmp)
        cli=base/"design.py"
        shutil.copyfile(ROOT/"desrid_design.py",cli)
        def run(*args,ok=True):
            p=subprocess.run([sys.executable,"-X","utf8",str(cli),"studio",*args],
                             capture_output=True,encoding="utf-8",cwd=base)
            assert (p.returncode==0)==ok,(args,p.stderr,p.stdout[:240])
            if not ok:
                assert "Traceback" not in p.stderr,p.stderr
                return
            return json.loads(p.stdout)

        def save(path,obj):
            (base/path).write_text(json.dumps(obj),encoding="utf-8")
        def read(path):
            return json.loads((base/path).read_text(encoding="utf-8"))

        d=json.loads((ROOT/"examples/noty/direction.json").read_text(encoding="utf-8"))
        save("direction.json",d)
        assert run("check",".")["analysis"]["distinctOrders"]==3
        run("render",".","design.py",ok=False)
        for key in ("focus","silhouette","order","html","flow"):
            draft=read("direction.json")
            draft["routes"][2][key]=draft["routes"][0][key]
            save("direction.json",draft)
            run("check",".",ok=False)
            save("direction.json",d)
        save("direction.json",dict(d,routes=d["routes"][:2]))
        run("check",".",ok=False)
        save("direction.json",d)

        row=dict(id="demo",profile="commerce",choice="отказ",context="Каталог",quote="В A хорош ритм, в B плох шрифт",topics=["нот"])
        doc=dict(schema="desrid-feedback/1",items=[row])
        save("notes.json",doc)
        run("learn","memory.json","notes.json")
        row["details"]=[dict(variant="A",feature="хорош ритм",effect="сохранить"),
                        dict(variant="B",feature="плох шрифт",effect="избегать")]
        save("notes.json",doc)
        assert run("learn","memory.json","notes.json","--preview")["detailUpdates"]==1
        assert "details" not in read("memory.json")["items"][0]
        run("learn","memory.json","notes.json")
        assert run("learn","memory.json","notes.json")["detailUpdates"]==0
        row["details"][0]["feature"]="фантазия"
        save("notes.json",doc)
        run("learn","memory.json","notes.json",ok=False)
        assert read("memory.json")["items"][0]["details"][0]["feature"]=="хорош ритм"
        if browser:
            for index,k in enumerate("ABC"):
                (base/(k+".html")).write_text('<meta charset=utf-8><style>body{background:#eee}</style><h1>Рондо '+k+'</h1><p data-art>Тест</p>', encoding="utf-8")
            b=run("board",".")
            assert b["patterns"] and not b["errors"]
            assert run("status",".")["stage"]=="judge"
            f=read("b001/critic/feedback.json")
            report=read("b001/critic/report.json")
            f.update(kind="independent",reviewer="  СТУДИЯ ",reason="Три повторения",keep="Цены",change="Изменить структуру",
                     verdict="restart",common="Похожие решения",evidence=[s["image"] for s in report["states"]])
            for k in f["findings"]:
                f["findings"][k]=dict(type="Шрифт",color="Цвет",art="Графика",ux="Управление")
            save("f.json",f)
            run("judge",".","f.json",ok=False)
            f["reviewer"]="Рецензент"
            save("f.json",dict(f,evidence=[]))
            run("judge",".","f.json",ok=False)
            save("f.json",f)
            assert run("judge",".","f.json")["stage"]=="restart"
            run("render",".","A.html",ok=False)
            run("board",".","--change","Косметика",ok=False)
            for k in "ABC":
                shutil.copyfile(ROOT/"examples/noty"/(k+".html"),base/(k+".html"))
            b=run("board",".","--change","Сменили подачу")
            assert not b["errors"] and read("b002/critic/brief.json")["iteration"]["keep"]=="Цены"
            run("judge",".","f.json",ok=False)
            f.update(id=b["id"],choice="B",verdict="select")
            save("f.json",f)
            assert run("judge",".","f.json")["choice"]=="B"
            assert not run("render",".","B.html")["technical"]
            assert read("v001/direction.json")["selected"]==d["routes"][1]["name"]
            (base/"b002/critic/A-390x844.png").write_bytes(b"edited")
            run("render",".","B.html","--change","X",ok=False)
    print("OK: 5.2 directions, detail attribution and isolation"+(", browser, restart and selection" if browser else ""))


if __name__=="__main__":
    verify("--browser" in sys.argv)

