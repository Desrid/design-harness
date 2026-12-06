"""Assemble an offline blind review or decode a completed ballot. No third-party packages."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import secrets

ROOT = Path(__file__).resolve().parent
TASKS = {
    "desk": ("Рабочий экран смены", "Рабочий экран", ["1280 × 600"]),
    "story": ("Редакционная страница", "Статья", ["1280 × 800 · полоса", "390 × 844 · полоса"]),
    "fix": ("Локальная правка по эталону", "Локальная правка", ["Длинная подпись", "Короткая подпись"]),
}


def package(output):
    tasks, sources = [], {}
    for task_id, (title, short, scenes) in TASKS.items():
        brief = (ROOT / "briefs" / (task_id+".md")).read_text(encoding="utf-8")
        entries = {}
        for arm in (["one","two","ref"] if task_id=="fix" else ["one","two"]):
            base = task_id+"-"+arm
            path = ROOT / ("briefs/reference.html" if arm=="ref" else f"renders/{base}.html")
            html = path.read_text(encoding="utf-8-sig")
            shots = [(ROOT / "captures" / f"{base}-{i}.webp").read_bytes() for i in range(len(scenes))]
            sources[base] = [hashlib.sha256(html.encode()).hexdigest()] + [hashlib.sha256(s).hexdigest() for s in shots]
            entries[arm] = {"html":html,"shots":["data:image/webp;base64,"+base64.b64encode(s).decode() for s in shots]}
        tasks.append(dict(id=task_id,title=title,short=short,brief=brief,scenes=scenes,variants=entries))
    identity = json.dumps([sources,[(t["id"],t["brief"]) for t in tasks]],sort_keys=True).encode()
    round_id = hashlib.sha256(identity).hexdigest()[:16]
    private = ROOT / "private"
    private.mkdir(exist_ok=True)
    keyfile = private / (round_id+".json")
    if keyfile.exists():
        mapping = json.loads(keyfile.read_text(encoding="utf-8"))["mapping"]
    else:
        mapping = {t["id"]:secrets.choice(["A","B"]) for t in tasks}
        keyfile.write_text(json.dumps({"round":round_id,"mapping":mapping,"hashes":sources},indent=2),encoding="utf-8")
    for t in tasks:
        v=t["variants"]
        order = ["one","two"] if mapping[t["id"]]=="B" else ["two","one"]
        t["variants"]=dict(zip(["A","B"],(v[k] for k in order)))
        if "ref" in v:
            t["variants"]["ref"]=v["ref"]
    data=json.dumps({"round":round_id,"tasks":tasks},ensure_ascii=False).replace("<","\\u003c")
    page=(ROOT/"viewer.html.in").read_text(encoding="utf-8")
    output.write_bytes(page.replace("PAYLOAD",data).encode("utf-8"))
    print(f"Blind review: {round_id}, {len(tasks)} tasks.")


def score(ballot):
    data=json.loads(ballot.read_text(encoding="utf-8-sig"))
    round_id=data["round"]
    if not isinstance(round_id,str) or len(round_id)!=16 or any(c not in "0123456789abcdef" for c in round_id):
        raise ValueError("Неверный номер прогона.")
    key=json.loads((ROOT/"private"/(round_id+".json")).read_text(encoding="utf-8"))
    if data.get("schema")!=1 or set(data["answers"])!=set(key["mapping"]):
        raise ValueError("Проверьте версию и полноту бюллетеня.")
    report=[]
    for task, harness in key["mapping"].items():
        a=data["answers"][task]
        if a["vote"] not in ("A","B","tie","neither") or not a["why"].strip():
            raise ValueError("Нужны выбор и основание для каждой задачи.")
        baseline="A" if harness=="B" else "B"
        result={"tie":"равноценны","neither":"оба требуют переделки"}.get(a["vote"],"с харнессом" if harness==a["vote"] else "контроль")
        report.append({"задача":task,"выбор":result,"основание":a["why"],"правки с харнессом":a["fix"+harness],"правки контроля":a["fix"+baseline]})
    return report


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--score",type=Path)
    parser.add_argument("--out",type=Path,default=ROOT.parent/"Desrid-Blind-Review.html")
    args=parser.parse_args()
    if args.score:
        print(json.dumps(score(args.score),ensure_ascii=False,indent=2))
    else:
        package(args.out)
