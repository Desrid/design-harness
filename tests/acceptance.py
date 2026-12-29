"""Executable regression tests for the final-file UI policy."""
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]

CASES=[
    ("Для журнала подготовь фоторассказ о жизни океана. Читатель открывает три главы.", "editorial"),
    ("Магазин обжарщиков. Дай сравнить три сорта кофе. Покажи цену, добавь корзину.", "commerce"),
    ("Диспетчер терминала проверяет занятость площадки, находит контейнер и переносит его.", "dashboard"),
    ("Для теннисного клуба сделай запись на корт.", "service"),
    ("Фестиваль кино. Зритель смотрит программу, добавляет сеансы в расписание.", "product")]
HTML="""<!doctype html><html lang="ru"><meta charset="utf-8"><style>
html{scrollbar-gutter:stable} body{background:#fff;margin:24px;color:#111}
body:has(dialog[open]){overflow:hidden}
h1{font:32px Arial;margin:0 0 8px}p{margin:0 0 50px;font:18px Arial}
button{appearance:none;color:white;background:#111;border:none;padding:14px}
button:focus-visible{outline:3px solid blue;outline-offset:4px}
</style><header><h1>Выбор места</h1><p>Зал у реки</p></header>
<button id="pick" onclick="document.querySelector('dialog').showModal()">Выбрать</button>
<dialog><p id="result">Ряд 4</p><button id="exit" onclick="this.closest('dialog').close()">Закрыть</button></dialog></html>"""
CONFIG=dict(controls=["#pick"],layers=dict(anchors=["header","#pick"],
    cases=[dict(name="seat",open="#pick",layer="dialog",close="#exit")]),
    spacing=dict(background="#ffffff",groups=[dict(name="seat",axis="y",inner=["h1","header p"],outer=["header p","#pick"])]))


def verify(browser=False):
    with tempfile.TemporaryDirectory() as tmp:
        w=Path(tmp)
        shutil.copyfile(ROOT/"desrid_design.py",w/"design.py")
        def run(*args,code=0):
            proc=subprocess.run([sys.executable,"-X","utf8","design.py",*args],cwd=w,encoding="utf8",capture_output=True)
            assert (proc.returncode==code if code>=0 else proc.returncode!=0) and "Traceback" not in proc.stderr,(args,proc.stderr[:350],proc.stdout[:180])
            if code>=0:
                return json.loads(proc.stdout)
        def save(f,d):
            (w/f).write_text(json.dumps(d),encoding="utf8")
        def read(f):
            return json.loads((w/f).read_text(encoding="utf8"))
        for goal,profile in CASES:
            result=run("start",goal,"--json","--without-examples")
            assert result["mode"]=="new" and result["profile"]==profile,result["mode"]
            checks=result["acceptance"]
            assert len({r["id"] for r in checks})==7 and all(set(r["cards"])<=set(result["cards"]) for r in checks)
        for goal,mode in [("Проверь магазин, пользователь добавляет в корзину","audit"),
                          ("Добавь выбор в существующий каталог","extend"),("Исправь отступ в списке","fix")]:
            assert run("start",goal,"--json")["mode"]==mode
        save("bad.json",dict(layers=dict(anchors=[],cases=[])))
        (w/"page.html").write_text(HTML,encoding="utf8")
        run("studio","preflight","page.html","--out","bad","--config","bad.json",code=-1)
        save("range.json",dict(spacing=dict(background="#ffffff",groups=[
            dict(CONFIG["spacing"]["groups"][0],minInner=12,maxInner=4)])))
        run("studio","preflight","page.html","--out","range","--config","range.json",code=-1)
        if browser:
            choice_css=(ROOT/"src"/"choice.css").read_text(encoding="utf8")
            choice_js=(ROOT/"src"/"choice.js").read_text(encoding="utf8")
            sample=HTML.replace("</style>",choice_css+"</style>").replace("</html>",
                '<div id="slot"></div><script>'+choice_js+
                'const render=createChoiceControls(()=>{});document.getElementById("slot").innerHTML='
                'render("stage","Этап",["Все этапы","Контакт"],0)</script></html>')
            (w/"choice.html").write_text(sample,encoding="utf8")
            save("choice.json",dict(CONFIG,controls=["#pick","#stage"]))
            run("studio","preflight","choice.html","--config","choice.json","--out","choice-ok")
            save("config.json",CONFIG)
            d=dict(schema="desrid-direction/3",mode="system",profile="service",brief="Сделай выбор места",author="Иван",
                   audience="Гости",goal="Выбрать",emotion="Уверенность",material="Зал",sample="Выбор места",
                   typography="Система",palette="Чёрный",graphics="Текст",selected="Зал",reason="Доступно",
                   preserve="Компоненты",sources=[dict(source="Афиша",observation="Ряд",apply="Зал",limit="Место")],
                   routes=[dict(name="Зал",focus="Ряд",flow="Зал и ряд",risk="Выбор")],sizes=["390x844","1280x720"],
                   steps=[dict(selector="#pick",expect="Ряд 4",checks=[dict(selector="#result",text="Ряд 4")]),
                          dict(selector="#exit",expect="Выбрать",checks=[dict(selector="dialog",hidden=True)])])
            save("direction.json",d)
            result=run("studio","render",".","page.html","--config","config.json")
            assert not result["technical"] and not result["blockers"],result
            form=read("v001/critic/feedback.json")
            report=read("v001/critic/report.json")
            assert len(report["acceptance"]["files"])==2
            form.update(reviewer="Проверка",verdict="accept",art="План",ux="Место",typography="Заголовок",qa="Сценарий",
                        evidence=[row["image"] for row in report["states"]])
            save("answer.json",form)
            cmd=["studio","review",".","answer.json","--html","page.html"]
            run(*cmd,code=-1)
            for key,views in form["acceptance"].items():
                for size,row in views.items():
                    row.update(image=size+"-0.png",decision="pass",observation=key+size)
            form["quality"].update(level="ready",reference="Афиша",difference="Выбор",behavior="Ряд",risk="Высота",motion="instant")
            save("answer.json",form)
            run(*cmd[:-2],code=-1)
            assert run(*cmd)["stage"]=="peer-reviewed"
            assert run("studio","status",".","--html","page.html")["sameDelivery"]
            (w/"page.html").write_text(HTML.replace("scrollbar-gutter:stable","").replace("</header>",
                "</header><select id='native'><option>Ряд</option></select>").replace("</style>",
                "select{border:1px solid}select:focus{outline:3px solid blue}</style>"),encoding="utf8")
            run("studio","status",".","--html","page.html",code=-1)
            save("override.json",dict(CONFIG,systemSelect="historical bypass"))
            run("studio","preflight","page.html","--config","override.json","--out","override",code=-1)
            save("faults.json",dict(CONFIG,controls=["#native"]))
            bad=run("studio","preflight","page.html","--config","faults.json","--out","bad-ui",code=2)
            assert {"layer-shift","double-ring","system-select"}<={b["code"] for b in bad["blockers"]},bad
            (w/"page.html").write_text(HTML.replace("</header>", """</header>
                <input type="date"><input type="number"><select style="appearance:none" hidden><option>Все</option></select>
                <button role="combobox" aria-expanded="false" style="padding:0">
                  <span>Этап</span><svg width="16" height="16"></svg>
                </button>"""),encoding="utf8")
            save("partial.json",CONFIG)
            bad=run("studio","preflight","page.html","--config","partial.json","--out","partial",code=2)
            assert {"system-select","system-input","untested-choice","chevron-spacing"}<={b["code"] for b in bad["blockers"]},bad
            icon='<svg width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="7"/></svg>'
            html=HTML.replace("</style>", """
                #list{height:164px;overflow:auto}
                #list::before,#list::after{display:block;content:"";height:80px}
                #exit{display:flex;align-items:center;padding:4px}
                #exit svg{display:block}
                </style>""").replace('<button id="pick"', '<div id="list"><button id="pick"').replace(
                '</button>\n<dialog>', '</button></div>\n<dialog>').replace('>Закрыть</button>', '>'+icon+'</button>')
            save("edge.json",CONFIG)
            (w/"page.html").write_text(html,encoding="utf8")
            good=run("studio","preflight","page.html","--out","stable","--config","edge.json","--sizes","1280x720")
            assert not good["blockers"],good
            # The list visibly jumps and then returns before the final screenshot.
            html=html.replace("padding:4px","padding:4px 4px 4px 0").replace(
                "document.querySelector('dialog').showModal()",
                "const y=list.scrollTop;list.scrollTop=0;setTimeout(()=>list.scrollTop=y,135);document.querySelector('dialog').showModal()")
            (w/"page.html").write_text(html,encoding="utf8")
            bad=run("studio","preflight","page.html","--out","shift","--config","edge.json","--sizes","1280x720",code=2)
            assert {"icon-edge","scroll-jump","layer-shift"}<={b["code"] for b in bad["blockers"]},bad
            for check in read("shift/report.json")["checks"]:
                assert check["layers"]["rows"][0]["cycle"]["nested"][0]["dy"]>0
                assert check["controls"][0]["cycle"]["nested"][0]["selector"]=="#list"
            assert any("left" in edge["px"] for b in bad["blockers"] if b["code"]=="icon-edge"
                       for edge in b["data"]["edges"])
    print("OK 5.5: routing, rule coverage, invalid config"+(", browser gate & final HTML binding" if browser else ""))

if __name__=="__main__":
    verify("--browser" in sys.argv)

