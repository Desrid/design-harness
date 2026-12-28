"""Regression tests for the professional comparison and local taste import."""
from pathlib import Path
import tempfile
import json
import shutil
import subprocess
import sys

ROOT=Path(__file__).resolve().parents[1]


def verify(browser=False,modern=False):
    with tempfile.TemporaryDirectory() as tmp:
        base=Path(tmp)
        shutil.copyfile(ROOT/"desrid_design.py",base/"design.py")

        def load(name):
            return json.loads((base/name).read_text(encoding="utf-8"))

        def save(name,obj):
            (base/name).write_text(json.dumps(obj),encoding="utf-8")

        def run(*args,ok=True):
            cmd=[sys.executable,"-X","utf8","design.py"]
            if args[0]!="start":
                cmd.append("studio")
            p=subprocess.run(cmd+list(args),cwd=base,capture_output=True,encoding="utf-8")
            assert (p.returncode==0)==ok and "Traceback" not in p.stderr,(args,p.stderr,p.stdout[:240])
            if ok:
                return json.loads(p.stdout)

        routed=run("start","Сделай конфигуратор. Пользователь может исправить выбор и скачать превью","--json")
        assert (routed["mode"],routed["profile"])==("new","editor")
        assert run("start","Ревью конфигуратора","--json")["mode"]=="audit"
        refs=run("references")
        assert len({r["id"] for r in refs})==len(refs)==12
        votes=dict(schema="desrid-taste/1",items=[dict(id="henle",overall="no",aspects={"type":"keep"})])
        save("test.json",votes)
        run("taste","test.json","--save",".desrid/taste.json")
        run("taste","test.json","--save",".desrid/taste.json",ok=False)
        start=["start","Создай каталог нот","--json","--profile"]
        assert run(*start,"commerce")["taste"][0]["aspects"]=={"type":"keep"}
        assert "taste" not in run(*start,"commerce","--without-examples")
        assert "taste" not in run(*start,"editor")
        save(".desrid/priority.json",dict(schema="desrid-priority/1",quote="Видимость цены"))
        assert run(*start,"editor")["priority"]=="Видимость цены"
        assert "priority" not in run(*start,"commerce","--without-examples")
        for bad in [votes["items"]*2,[],[dict(id="henle",overall="yes",aspects={"type":"maybe"})]]:
            save("bad.json",dict(votes,items=bad))
            run("taste","bad.json",ok=False)

        d=json.loads((ROOT/"examples/noty/direction.json").read_text(encoding="utf-8"))
        d["schema"]="desrid-direction/4"
        d["fontTrials"]=[dict(family=f,source="local",proof="Рондо") for f in ("Arial","Georgia")]
        for r,role in zip(d["sources"],("task","contrast")):
            r.update(role=role,work=r["source"],view="desktop",criterion="Выбор издания")
        for r in d["routes"]:
            r.update(hierarchy="Крупное название",family="Arial",paletteRole="Акцент",medium="type")
        if modern:
            d["schema"]="desrid-direction/5"
            for r in d["routes"]:
                r.update(idea=r["focus"],substitute="Изменится предмет")
        save("direction.json",d)
        run("check",".")
        for key in ("sources","fontTrials"):
            save("direction.json",dict(d,**{key:[d[key][0]]*2}))
            run("check",".",ok=False)
        save("direction.json",d)
        if browser:
            for k in "ABC":
                (base/(k+".html")).write_text('<meta charset=utf-8><h1>Рондо '+k+'</h1><p data-art>Тест</p><button data-test=act style="margin-top:1100px">Дальше</button>',encoding="utf-8")
            b=run("board",".")
            assert b["next"]==run("status",".")["stage"]=="benchmark" and not b["errors"]
            folder="b001/critic/"
            assert "B-390x844.png" not in (base/folder/"A.html").read_text(encoding="utf-8")
            form=load(folder+"benchmark.json")
            form["reviewer"]="Критик"
            shots=load(folder+"report.json")["states"]
            for k,item in form["candidates"].items():
                item.update(composition="Ритм",type="Курсив",art="Издание",color="Обложка",ux="Выбор",
                            decision="reject",reason="Нет иерархии",evidence=[s["image"] for s in shots if s["letter"]==k])
                if modern:
                    item.update(identity="replaceable",loss="Без потерь",argument="Понятный предмет")
                    for v in item["viewports"].values():
                        v.update(first="Издание",second="Цена",risk="Мелкая подпись")
                for check in item["comparisons"]:
                    check["difference"]="Цены спорят с названиями"
            f=load(folder+"feedback.json")
            f.update(kind="independent",reviewer="Критик",reason="Повтор",keep="Текст",change="Изменить",
                     verdict="select",choice="B",common="Близкие",evidence=[s["image"] for s in shots])
            for k,item in form["candidates"].items():
                f["findings"][k]=item
            save("answer.json",f)
            run("judge",".","answer.json",ok=False)
            save("test.json",dict(form,reviewer=d["author"]))
            run("benchmark",".","test.json",ok=False)
            save("test.json",form)
            assert run("benchmark",".","test.json")["restart"]
            run("judge",".","answer.json",ok=False)
            save("answer.json",dict(f,choice="",verdict="restart"))
            assert run("judge",".","answer.json")["stage"]=="restart"
            for k in "ABC":
                shutil.copyfile(ROOT/"examples/noty"/(k+".html"),base/(k+".html"))
            if modern:
                assert all(x["visual"]["colors"] and x["visual"]["artDelta"]>0 and x["visual"]["areas"]["action"]==0 for x in shots)
                run("board",".","--change","Старая идея",ok=False)
                for r in d["routes"]:
                    r["idea"]+=" по обложке"
                save("direction.json",d)
            b=run("board",".","--change","Новые обложки")
            form["id"]=f["id"]=b["id"]
            form["candidates"]["A"]["decision"]="pass"
            save("test.json",form)
            if modern:
                run("benchmark",".","test.json",ok=False)
                form["candidates"]["A"]["identity"]="specific"
                save("test.json",form)
                run("benchmark",".","test.json",ok=False)
                form["candidates"]["A"]["interaction"]=dict(level="ready",reference=d["sources"][0]["work"],
                    action="Выбрать",response="Открыть",returnPath="Закрыть",motion="instant",weakness="Мелкая цена")
                save("test.json",form)
            assert run("benchmark",".","test.json")["eligible"]==["A"]
            save("answer.json",f)
            run("judge",".","answer.json",ok=False)
            save("answer.json",dict(f,choice="A"))
            assert run("judge",".","answer.json")["stage"]=="select"
            assert run("status",".")["choice"]=="A"
            assert not run("render",".","A.html")["technical"]
            if modern:
                end=load("v001/critic/feedback.json")
                report=load("v001/critic/report.json")
                evidence=[x["image"] for k in ("states","surroundings","motion") for x in report[k]]
                end.update(reviewer="Критик",verdict="accept",evidence=evidence,identity="replaceable",loss="Нет",
                           argument="Видно",art="Графика",ux="Логика",qa="Нет",typography="Читается",
                           hierarchy="Цена",color="Зелёный",surroundings="Ясно",motion="Плавно")
                save("end.json",end)
                run("review",".","end.json",ok=False)
                end.update(verdict="restart",issues=[dict(image=evidence[0],observation="Повтор",impact="Подмена",fix="Пересобрать")])
                save("end.json",end)
                assert run("review",".","end.json")["stage"]=="restart"
                run("render",".","A.html","--repeat","--change","Та же идея",ok=False)
    print("OK", "5.4" if modern else "5.3", " references, taste, direction"+(", per-sketch rejection, restart and selection" if browser else ""))


if __name__=="__main__":
    verify("--browser" in sys.argv)
    verify("--browser" in sys.argv,True)
