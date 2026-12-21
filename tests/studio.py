"""Synthetic fixtures only. Run directly with --browser for Playwright coverage."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[1]


def verify(browser=False):
    with tempfile.TemporaryDirectory() as work:
        base=Path(work)
        cli=base/"desrid_design.py"
        cli.write_bytes((ROOT/"desrid_design.py").read_bytes())

        def run(*args,ok=True):
            result=subprocess.run([sys.executable,"-X","utf8",str(cli),*map(str,args)],
                    cwd=base,env={**os.environ,"PYTHONIOENCODING":"utf-8"},capture_output=True,encoding="utf-8")
            assert (result.returncode==0)==ok,(args,result.stderr,result.stdout[:250])
            if not ok:
                assert "Traceback" not in result.stderr,result.stderr
                return result.stderr
            return json.loads(result.stdout)

        def studio(*args,ok=True):
            return run("studio",*args,ok=ok)

        def save(p,data):
            (base/p).write_text(json.dumps(data,ensure_ascii=False),encoding="utf-8")

        def load(p):
            return json.loads((base/p).read_text(encoding="utf-8"))

        brief="Сделай сайт для выбора курсов"
        studio("init","trial","--profile","service","--brief",brief)
        studio("init","trial","--profile","service","--brief",brief,ok=False)
        studio("check","trial",ok=False)
        dest="trial/direction.json"
        d=load(dest)
        d.update(author="Автор",audience="Студенты",goal="Выбор",emotion="Спокойствие",material="План урока",
                 typography="Гротеск",sample="Язык и речь",palette="Цвет бумаги",graphics="Фрагмент тетради",
                 selected="А",reason="Виден план",steps=[{"selector":"button","expect":"Итог"}])
        d["sources"]=[dict(source=s,observation="Плотный набор",apply="Заголовок",limit="Малый экран") for s in ("лист","плакат")]
        d["routes"]=[dict(name=s,focus="План",flow="Слева",risk="Мелкий текст") for s in ("А","Б")]
        save(dest,d)
        studio("check","trial",ok=False)
        d["routes"][1]["flow"]="Сверху"
        save(dest,d)
        assert studio("check","trial")["selected"]=="А"
        tasks=[dict(id=i,brief=brief,answers=dict.fromkeys("ABC","example")) for i in ("01","02")]
        digest=hashlib.sha256(json.dumps(tasks,ensure_ascii=False,sort_keys=True,separators=(",",":")).encode()).hexdigest()[:16]
        save("tasks.json",dict(round=digest,tasks=tasks))
        ballot=dict(round=digest,votes={"01":dict(pick="tie",why="Слишком тесно"),"02":dict(pick="B")})
        save("vote.json",ballot)
        save("meta.json",dict.fromkeys(("01","02"),dict(profile="service",topics=["курс"],tags=[])))
        learn=("learn",".desrid/memory.json","vote.json","--review","tasks.json","--context","meta.json")
        assert studio(*learn)["added"]==2
        assert studio(*learn)["added"]==0
        ballot["votes"]["01"]["why"]="Другое"
        save("vote.json",ballot)
        studio(*learn,ok=False)
        ballot["round"]="invalid"
        save("vote.json",ballot)
        studio(*learn,ok=False)
        first=run("start",brief,"--json")
        assert len(first["feedback"])==1 and first["feedback"][0]["quote"]=="Слишком тесно"
        for a in [("start",brief,"--without-examples"),("start",brief,"--profile","widget"),
                  ("start","Сделай сайт о книгах"),("start",brief,"--mode","fix","--focus","type")]:
            assert "feedback" not in run(*a,"--json")
        if browser:
            html=base/"test.html"
            html.write_text('<meta charset=utf-8><style>body{background:#ffefd7;color:#9e3b18}h1{font:40px Georgia}</style>'
                            '<p>Занятия</p><h1>Выбор <i>курса</i></h1><button onclick="this.innerText=\'Итог\'">Далее</button>',encoding="utf-8")
            result=studio("render","trial","test.html")
            assert not result["technical"],result
            folder=Path(result["folder"])
            report=load(folder/"report.json")
            signals={s["kind"] for s in report["states"][0]["signals"]}
            assert {"commonStack","italic","eyebrow","earthPalette"}<=signals,signals
            assert len(report["states"])==4
            f=load(folder/"feedback.json")
            f.update(kind="independent",reviewer="Автор",verdict="accept",art="A",ux="B",typography="C",qa="D",
                     evidence=[s["image"] for s in report["states"]])
            save("critique.json",f)
            studio("review","trial","critique.json",ok=False)
            f.update(reviewer="Критик",verdict="revise",issues=[dict(image=f["evidence"][0],observation="Дубль",
                       impact="Теряется заголовок",fix="Убрать подпись")])
            save("critique.json",f)
            assert studio("review","trial","critique.json")["stage"]=="revise"
            studio("render","trial","test.html","--change","Та же версия",ok=False)
            html.write_text(html.read_text(encoding="utf-8").replace("<p>Занятия</p>",""),encoding="utf-8")
            next_run=studio("render","trial","test.html","--change","Убрана подпись")
            studio("review","trial","critique.json",ok=False)
            f.update(id=next_run["id"],verdict="accept",issues=[])
            save("critique.json",f)
            status=studio("review","trial","critique.json")
            assert status["stage"]=="peer-reviewed" and status["designerApproval"] is None
            assert studio("compare","trial/v001","trial/v002")["repeated"]
            (base/"trial/v002/critic"/f["evidence"][0]).write_bytes(b"edited")
            studio("status","trial",ok=False)
    print("OK: studio direction, local feedback, isolation, ballot integrity"+(", renders, revision and peer review" if browser else ""))


if __name__=="__main__":
    verify("--browser" in sys.argv)
