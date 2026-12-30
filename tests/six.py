"""Version 6: deterministic fixtures, no human evaluations or external sites."""
import copy
import json
import runpy
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
lib=runpy.run_path(str(ROOT/"desrid_design.py"))
data=lib["DATA"]
save=lib["_save"]
read=lib["_read"]


def fails(fn,*args):
    try:
        fn(*args)
    except ValueError:
        return
    raise AssertionError("Unexpected admission: "+fn.__name__)


def make_direction():
    d=read(ROOT/"examples/noty/direction.json")
    d.update(schema="desrid-direction/6",profile="product",sample="Выбор места",subject="",
             sizes=["390x844","1280x720"],flow=dict(mode="browse",operation="Выбор ряда",invalid=False,undo=False),
             steps=[dict(selector="#pick",expect="Ряд 4",phase="open",
                         checks=[dict(selector="#result",role="object",exact="Ряд 4")]),
                    dict(selector="#exit",action="press",key="Escape",expect="Выбрать",phase="next",
                         checks=[dict(selector="dialog",hidden=True),dict(selector="h1",role="object",exact="Выбор места"),
                                 dict(selector="#pick",role="result",exact="Выбрать",focused=True)])])
    d["fontTrials"]=[dict(family=f,source="local",proof="Выбор места") for f in ("Arial","Georgia")]
    for r,role in zip(d["sources"],("task","contrast")):
        r.update(role=role,work=r["source"],view="desktop",criterion="Ряд",evidence="description",
                 operation="Выбор ряда",response="Открывается схема")
    for r,k in zip(d["routes"],"ABC"):
        r.update(idea=r["focus"],substitute="Нет ряда",method="Способ "+k,hierarchy="Место",
                 family="Arial",paletteRole="Акцент",medium="type",html=k+".html")
    return d


def edit_case():
    return dict(profile="dashboard",flow=dict(mode="edit",operation="Изменить остаток",invalid=True,undo=True),
                steps=[dict(phase="invalid",selector="#n",action="fill",input="-1",expect="Ошибка",
                            checks=[dict(selector="#err",role="error",exact="Ошибка"),dict(selector="#saved",role="stored",exact="2")]),
                       dict(phase="draft",selector="#n",action="fill",input="3",expect="Итого",
                            group=dict(input="#n",effect="#sum",apply="#save"),
                            checks=[dict(selector="#n",role="draft",value="3"),dict(selector="#saved",role="stored",exact="2")]),
                       dict(phase="commit",selector="#n",action="press",key="Enter",expect="Итого",
                            checks=[dict(selector="#row",role="object",exact="X"),dict(selector="#saved",role="result",exact="3")]),
                       dict(phase="next",selector="#next",expect="Итого",
                            checks=[dict(selector="#row",role="object",exact="Y"),dict(selector="#n",role="result",value="8",focused=True)]),
                       dict(phase="undo",selector="#undo",expect="Итого",
                            checks=[dict(selector="#row",role="object",exact="X"),dict(selector="#saved",role="result",exact="2")])])


def verify(browser=False):
    d=make_direction()
    lib["_direction"](d,data)
    assert lib["_provisional"](d)
    d["sources"][0]["evidence"]="recording"
    fails(lib["_direction"],d,data)
    d["sources"][0]["proof"]="Запись 00:01"
    assert not lib["_provisional"](d)
    d["routes"][0]["steps"]=copy.deepcopy(d["steps"])
    d["routes"][0]["steps"][1]["checks"][2]["exact"]="Заменено"
    fails(lib["_direction"],d,data)
    d["routes"][0]["steps"][1]["checks"][2]["exact"]="Выбрать"
    d["routes"][0]["steps"][0]["selector"]="button#pick"
    lib["_direction"](d,data)
    e=edit_case()
    flow=lib["_flow"]
    flow(e,e["steps"])
    for i in range(5):
        fails(flow,e,e["steps"][:i]+e["steps"][i+1:])
    for index,key,value in [(1,"group",{}),(2,"action","evaluate"),(3,"checks",e["steps"][2]["checks"])]:
        bad=copy.deepcopy(e["steps"])
        bad[index][key]=value
        fails(flow,e,bad)
    bad=copy.deepcopy(e["steps"])
    del bad[3]["checks"][1]["focused"]
    fails(flow,e,bad)
    fails(flow,dict(e,flow=dict(mode="static",operation="Показ")),[])
    flow(dict(profile="deck",flow=dict(mode="static",operation="Показ")),[])
    form=dict(hierarchyProof="План",risks=[dict(kind="write",outcome="fixed",observation="Запись",resolution="Исправлено",step=3)])
    states=[dict(size=s,step=3,checks=[{"pass":True}],phase="commit") for s in d["sizes"]]
    d_edit=dict(e,sizes=d["sizes"])
    lib["_disposition"](d_edit,dict(states=states),form)
    fails(lib["_disposition"],d_edit,dict(states=states),form,[dict(kind="write",observation="Пропущенная запись")])
    fails(lib["_disposition"],d_edit,dict(states=states[:1]),form)
    for outcome in ("open","limited"):
        fails(lib["_disposition"],d_edit,dict(states=states),dict(form,risks=[dict(form["risks"][0],outcome=outcome)]))
    if browser:
        with tempfile.TemporaryDirectory() as work:
            run_browser(Path(work),d,e)
    print("OK 6.0: flows, equivalent outcomes, evidence, risks"+(", browser replay, board, approval, render, review" if browser else ""))


def run_browser(root,d,e):
    html=root/"edit.html"
    html.write_text("""<meta charset=utf-8><b id=row>X</b><output id=saved>2</output><input id=n value=2>
    <output id=err></output><p id=sum>Итого</p><button id=save>Запись</button>
    <button id=next>Следующий</button><button id=undo>Отменить</button>
    <script>n.oninput=()=>err.textContent=+n.value<0?'Ошибка':''
    n.onkeydown=ev=>{if(ev.key==='Enter')saved.textContent=n.value}
    next.onclick=()=>{row.textContent='Y';n.value='8';n.focus()}
    undo.onclick=()=>{row.textContent='X';saved.textContent='2';n.value='2'}</script>""",encoding="utf8")
    args=SimpleNamespace(html=html,scenario=root/"flow.json",out=root/"out",sizes=["1280x720"])
    save(args.scenario,e)
    assert lib["_replay"](args,data)["passed"]
    assert read(args.out/"report.json")["views"][0]["frames"][1]["cluster"]["inputToApply"]>=0
    html.write_text(html.read_text(encoding="utf8").replace("n.focus()","next.focus()"),encoding="utf8")
    args.out=root/"wrong"
    assert not lib["_replay"](args,data)["passed"]
    args=SimpleNamespace(folder=root,change="",config=root/"config.json")
    base=runpy.run_path(str(ROOT/"tests/acceptance.py"))
    save(args.config,base["CONFIG"])
    for k in "ABC":
        (root/(k+".html")).write_text(base["HTML"].replace("Зал у реки","Зал "+k),encoding="utf8")
    with patch("secrets.SystemRandom.shuffle",lambda self,seq:seq.reverse()):
        b=lib["_board"](args,d,data)
    assert not b["errors"],b
    packet=root/"b001/critic"
    assert not (packet/"order.json").exists()
    viewer=(packet/"C.html").read_text(encoding="utf8")
    assert "C-390x844-step-2.png" in viewer and "A-390x844-step-2.png" not in viewer
    assert read(packet/"brief.json")["intent"]["C"]["method"]=="Способ A"
    form=read(packet/"benchmark.json")
    form["reviewer"]="Проверка"
    shots=read(packet/"report.json")["states"]
    for k,item in form["candidates"].items():
        frames=[s for s in shots if s["letter"]==k]
        assert all(not s["flow"]["errors"] for s in frames),frames[0]["flow"]
        item.update(composition="Ритм",type="Курсив",art="Зал",color="Ряд",ux="Выбор",identity="specific",
                    loss="Ряд",argument="План",decision="pass" if k=="C" else "revise",reason="Иерархия",
                    evidence=[s["image"] for s in frames],hierarchyProof="Ряд",firstAction="Выбор",
                    scenarioEvidence=[f["image"] for s in frames for f in s["flow"]["frames"]])
        item["interaction"].update(level="ready",reference=d["sources"][0]["work"],action="Выбор",response="Открыть",
                                   returnPath="Закрыть",motion="instant",weakness="Цвет")
        for v in item["viewports"].values():
            v.update(first="Зал",second="Ряд",risk="Кегль")
        for c in item["comparisons"]:
            c["difference"]="Цвет"
    last=form["candidates"]["C"]["scenarioEvidence"].pop()
    fails(lib["_benchmark"],root,form)
    form["candidates"]["C"]["scenarioEvidence"].append(last)
    lib["_benchmark"](root,form)
    f=read(packet/"feedback.json")
    f.update(reviewer="Проверка",reason="Зал",keep="План",verdict="select",choice="C",common="Ряды",
             evidence=[s["image"] for s in shots],findings=form["candidates"])
    fails(lib["_judge"],root,f)
    f["alternative"]="В другом варианте теряется ряд"
    assert lib["_judge"](root,f)["selectedFile"]=="A.html"
    assert lib["_approved"](root,d)["steps"][0]["selector"]=="button#pick"
    args.html=root/"A.html"
    result=lib["_render"](args,d,data)
    assert not result["technical"] and not result["blockers"],result
    path=root/"v001"
    form=read(path/"critic/feedback.json")
    report=read(path/"critic/report.json")
    form.update(reviewer="Проверка",verdict="accept",art="План",ux="Место",typography="Заголовок",qa="Сценарий",
                identity="specific",loss="Ряд",argument="План",hierarchy="Место",color="Фон",hierarchyProof="Зал",
                evidence=[row["image"] for row in report["states"]])
    for key,views in form["acceptance"].items():
        for size,row in views.items():
            row.update(image=size+"-0.png",decision="pass",observation=key+size)
    form["quality"].update(level="ready",reference=d["sources"][0]["work"],difference="Выбор",behavior="Ряд",motion="instant")
    form["risks"][0].update(kind="interaction",observation="Фокус",outcome="limited",resolution="Возврат",step=2)
    fails(lib["_review"],path,form)
    form["risks"][0]["outcome"]="disproved"
    assert lib["_review"](path,form)["stage"]=="peer-reviewed"
    assert lib["_status"](path)["acceptance"]=="6.0"


if __name__=="__main__":
    verify("--browser" in sys.argv)
