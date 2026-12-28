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
        assert d["schema"]=="desrid-direction/5" and len(d["routes"])==3
        d["schema"]="desrid-direction/2"  # compatibility with the earlier two-route project
        d.update(author="Автор",audience="Студенты",goal="Выбор",emotion="Спокойствие",material="План урока",
                 typography="Гротеск",sample="Язык и речь",palette="Цвет бумаги",graphics="Фрагмент тетради",
                 selected="А",reason="Виден план",steps=[{"selector":"button","expect":"Итог"}])
        d["sources"]=[dict(source=s,observation="Плотный набор",apply="Заголовок",limit="Малый экран") for s in ("лист","плакат")]
        d["routes"]=[dict(name=s,focus="План",flow="Слева",risk="Мелкий текст") for s in ("А","Б")]
        save(dest,d)
        studio("check","trial",ok=False)
        d["routes"][1]["flow"]="Сверху"
        d["tradeoff"]="Цена видна позже, зато можно сопоставить темы"
        for r in d["routes"]:
            r.update(order=["цель","уроки","цена"],silhouette="Сетка")
        save(dest,d)
        studio("check","trial",ok=False)
        d["routes"][1].update(order=["цена","цель","уроки"],silhouette="Шкала")
        save(dest,d)
        assert studio("check","trial")["selected"]=="А"
        legacy={k:v for k,v in d.items() if k not in ("schema","tradeoff","subject")}
        save(dest,legacy)
        assert studio("check","trial")["analysis"]["legacy"]
        d["profile"]="mobile"
        save(dest,d)
        studio("check","trial",ok=False)
        d["steps"][0]["checks"]=[{"selector":"button","text":"Итог","focused":True}]
        d["subject"]="h1"
        save(dest,d)
        assert studio("check","trial")["analysis"]["distinctOrders"]==2
        assert "product-flow" in run("start","Сделай мобильный банк","--json")["cards"]
        assert "whole-screen" in run("start","Собери CRM","--json")["cards"]
        assert "motion" in run("start","Сделай плавный переход волны в узел","--json")["cards"]
        for motion_brief in ("Переход какой-то дёрганый", "Сделай плавный пролёт камеры"):
            assert "motion" in run("start",motion_brief,"--json")["cards"]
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
        second=json.loads(json.dumps(tasks))
        second[0]["answers"]["A"]="revised"
        digest2=hashlib.sha256(json.dumps(second,ensure_ascii=False,sort_keys=True,separators=(",",":")).encode()).hexdigest()[:16]
        pair=hashlib.sha256((digest+"-"+digest2).encode()).hexdigest()[:16]
        save("after.json",dict(round=digest2,tasks=second))
        envelope=dict(schema="desrid-pair/1",id=pair,rounds=[
            dict(round=digest,votes={"01":dict(pick="tie",why="Слишком тесно"),"02":dict(pick="C")}),
            dict(round=digest2,votes={"01":dict(pick="A",why="Лучше отступы"),"02":dict(pick="A")})])
        save("pair.json",envelope)
        args=("learn","pair-memory.json","pair.json","--review","tasks.json","--after","after.json","--context","meta.json")
        assert studio(*args,"--preview")["newItems"]==2 and not (base/"pair-memory.json").exists()
        assert studio(*args)["added"]==2 and studio(*args)["added"]==0
        assert len(run("start",brief,"--json","--memory","pair-memory.json")["feedback"])==1
        meta=load("meta.json")
        meta["01"]["details"]={digest:[dict(variant="C",feature="тесно",effect="избегать")],
                              digest2:[dict(variant="A",feature="Лучше отступы",effect="сохранить")]}
        save("meta.json",meta)
        assert studio(*args,"--preview")["detailUpdates"]==2
        assert studio(*args)["detailUpdates"]==2 and studio(*args)["detailUpdates"]==0
        details=run("start",brief,"--json","--memory","pair-memory.json")["feedback"][0]["details"]
        assert [(d["variant"],d["sourceId"]) for d in details]==[("C",digest+"-01"),("A",digest2+"-01")]
        assert not run("start",brief,"--json","--memory","pair-memory.json","--without-examples").get("feedback")
        envelope["rounds"].reverse()
        save("pair.json",envelope)
        studio(*args,ok=False)
        assert len(load("pair-memory.json")["items"])==2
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
            assert len(report["surroundings"])==2
            assert report["states"][1]["checks"][0]["pass"]
            f.update(kind="independent",reviewer="Автор",verdict="accept",art="A",ux="B",typography="C",qa="D",
                     surroundings="Контекст есть",evidence=[s["image"] for s in report["states"]+report["surroundings"]])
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
            # An older direction format is not an exemption from final-file checks.
            assert next_run["blockers"]
            studio("review","trial","critique.json","--html","test.html",ok=False)
            assert studio("status","trial")["stage"]=="review"
            comparison=studio("compare","trial/v001","trial/v002")
            assert comparison["repeated"] and comparison["patterns"][0]["context"]=="revision"
            (base/"trial/v002/critic"/f["evidence"][0]).write_bytes(b"edited")
            studio("status","trial",ok=False)
            d["steps"][0].update(motion={"target":"#sample","ms":400})
            d["steps"][0]["checks"][0]["text"]="Другой результат"
            (base/"jump").mkdir()
            save("jump/direction.json",d)
            html.write_text('<meta charset=utf-8><h1>Тест</h1><div id="sample" style="height:80px;background:black"></div>'
                            '<button onclick="sample.style.background=\'white\';this.innerText=\'Итог\'">Далее</button>',encoding="utf-8")
            jump=studio("render","jump","test.html")
            assert [m["flag"] for m in jump["motion"]]==["jump","jump"]
            assert any("button" in e["msg"] for e in jump["technical"])
            (base/"smooth").mkdir()
            d["steps"][0]["checks"][0]["text"]="Итог"
            save("smooth/direction.json",d)
            html.write_text(html.read_text(encoding="utf-8").replace("background:black","background:black;transition:background .4s linear"),encoding="utf-8")
            smooth=studio("render","smooth","test.html")
            assert not smooth["technical"],smooth
            assert [m["flag"] for m in smooth["motion"]]==["inspect","inspect"]
            (base/"tracked").mkdir()
            motion=d["steps"][0]["motion"]
            motion.update(ms=3250,track="#tip")
            save("tracked/direction.json",d)
            studio("check","tracked")
            for key,bad in (("ms",10001),("track"," "),("track",False)):
                previous=motion[key]
                motion[key]=bad
                save("tracked/direction.json",d)
                studio("check","tracked",ok=False)
                motion[key]=previous
            motion["ms"]=640
            save("tracked/direction.json",d)
            # A brief excursion between two identical 80 ms snapshots.
            html.write_text(html.read_text(encoding="utf-8").replace('</div>', '<i id="tip" style="display:block;width:8px;height:8px"></i></div>')+
                            '<script>document.querySelector("button").addEventListener("click",()=>{'
                            'setTimeout(()=>tip.style.transform="translateX(60px)",255);'
                            'setTimeout(()=>tip.style.transform="",289)})</script>', encoding="utf-8")
            tracked=studio("render","tracked","test.html")
            for item in tracked["motion"]:
                assert item["flag"]=="inspect" and item["trajectory"]["maxStepPx"]==60,item
                assert item["trajectory"]["peakAtMs"]==256
                points=json.loads((base/"tracked/v001/critic"/item["trajectory"]["file"]).read_text())
                assert len(points)==41 and points[-1]["ms"]==640
    print("OK: studio direction, local feedback, isolation, ballot integrity"+(", renders, revision and peer review" if browser else ""))


if __name__=="__main__":
    verify("--browser" in sys.argv)
