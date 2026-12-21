"""Evidence and design feedback for the portable Desrid CLI."""
import argparse
import hashlib
import json
import re
import subprocess
import tempfile
from pathlib import Path


def _need(condition, message):
    if not condition:
        raise ValueError(message)


def _read(path):
    value = json.loads(path.read_text(encoding="utf-8-sig"))
    _need(isinstance(value, dict), f"Нужен JSON-объект в {path}")
    return value


def _save(path, value):
    with path.open("x", encoding="utf-8") as f:
        json.dump(value, f, ensure_ascii=False, indent=2)


def _hash(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _fields(row, names):
    _need(isinstance(row, dict), "Ожидается объект")
    for key in names.split():
        _need(isinstance(row.get(key), str) and row[key].strip(), "Заполни поле " + key)


def _feedback(row):
    _fields(row, "id profile context choice")
    _need(row["choice"] in ("выбор", "равноценны", "отказ", "правка"), "Проверь вид оценки")
    _need(isinstance(row.get("quote"), str), "Нужна цитата или пустая строка")
    _need(isinstance(row.get("topics"),list) and all(isinstance(w,str) and w.isalnum() and len(w)>=3
          for w in row["topics"]), "Проверь темы")
    _need(isinstance(row.get("tags", []), list) and all(isinstance(w,str) and w.strip()
          for w in row.get("tags", [])), "Проверь метки")


def _memory(path):
    doc = _read(path)
    _need(doc.get("schema") == "desrid-feedback/1" and isinstance(doc.get("items"),list),
          "Проверь формат локальной памяти")
    for row in doc["items"]:
        _feedback(row)
    _need(len({r["id"] for r in doc["items"]})==len(doc["items"]), "Повтор id в памяти")
    return doc["items"]


def studio_recall(path, profile, brief):
    words = re.findall(r"[^\W_]+", brief.casefold().replace("ё","е"))
    eligible = []
    for pos, r in enumerate(_memory(path)):
        if r["profile"] != profile or not r["quote"].strip():
            continue
        hits = sum(any(w.startswith(t.casefold().replace("ё","е")) for w in words)
                   for t in set(r["topics"]))
        if hits:
            eligible.append((hits, pos, r))
    return [r for _,_,r in sorted(eligible,reverse=True)[:2]]


def _ballot(args):
    review=_read(args.review)
    votes=_read(args.input)
    tasks=review.get("tasks")
    _need(isinstance(tasks,list) and tasks and isinstance(votes.get("votes"),dict),"Проверь задания и оценки")
    source=json.dumps(tasks,ensure_ascii=False,sort_keys=True,separators=(",",":"))
    _need(votes.get("round")==review.get("round")==hashlib.sha256(source.encode()).hexdigest()[:16],
          "Оценки от другого показа")
    meta=_read(args.context)
    rows=[]
    ids={t["id"] for t in tasks}
    _need(len(ids)==len(tasks) and votes["votes"].keys()<=ids,"Проверь номера заданий")
    for t in tasks:
        i=t["id"]
        vote=votes["votes"].get(i,{})
        _need(isinstance(vote,dict),"Проверь оценку")
        label=vote.get("pick","")
        if label=="": continue
        _need(label in ("A","B","C","tie","reject"),"Проверь выбранный вариант")
        context=meta.get(i)
        _fields(context,"profile")
        row=dict(id=review["round"]+"-"+i,profile=context["profile"],context=t.get("title") or t["brief"],
                 choice={"tie":"равноценны","reject":"отказ"}.get(label,"выбор"),label=label,
                 quote=vote.get("why",""),topics=context.get("topics",[]),tags=context.get("tags",[]),
                 samples=t["answers"])
        _feedback(row)
        rows.append(row)
    _need(rows,"Нет выбранных вариантов")
    return rows


def _learn(args, data):
    _need(bool(args.review)==bool(args.context),"Для бюллетеня укажи --review и --context вместе")
    incoming = _ballot(args) if args.review else _memory(args.input)
    old = _memory(args.file) if args.file.exists() else []
    by_id = {r["id"]:r for r in old}
    for r in incoming:
        _need(r["profile"] in data["profiles"], "Неизвестный профиль")
        _need(by_id.get(r["id"], r)==r, "Конфликт id " + r["id"])
        by_id[r["id"]] = r
    rows = list(by_id.values())
    if len(rows)>len(old):
        args.file.parent.mkdir(parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(dir=args.file.parent) as tmp:
            out=Path(tmp)/"merged.json"
            _save(out, {"schema":"desrid-feedback/1","items":rows})
            _need((_memory(args.file) if args.file.exists() else [])==old, "Память изменилась во время импорта")
            out.replace(args.file)
    tags = {}
    for r in rows:
        for tag in set(r.get("tags",[])):
            tags[tag]=tags.get(tag,0)+1
    return {"added":len(rows)-len(old),"total":len(rows),"withComment":sum(bool(r["quote"].strip()) for r in rows),
            "topicMentions":tags}


def _direction(d, data):
    _fields(d,"brief profile author audience goal emotion material typography sample palette graphics selected reason")
    _need(d["profile"] in data["profiles"],"Неизвестный профиль")
    _need(d.get("mode") in ("fresh","system"),"Выбери fresh или system")
    refs=d.get("sources")
    _need(isinstance(refs,list) and refs,"Укажи референсы или исходник проекта")
    for ref in refs:
        _fields(ref,"source observation apply limit")
    if d["mode"]=="fresh":
        _need(len({r["source"].strip().casefold() for r in refs})>=2,
              "Для нового языка нужны два разных источника, подойдут и локальные")
    else:
        _fields(d,"preserve")
    routes=d.get("routes")
    _need(isinstance(routes,list) and len(routes)>=(2 if d["mode"]=="fresh" else 1),"Проверь варианты")
    for route in routes:
        _fields(route,"name focus flow risk")
    for key in ("name","flow"):
        _need(len({" ".join(r[key].casefold().split()) for r in routes})==len(routes),
              "Разведи направления по полю " + key)
    _need(d["selected"] in [r["name"] for r in routes],"Укажи выбранное направление")
    _need(isinstance(d.get("sizes"),list) and len(d["sizes"])>=2 and
          all(isinstance(s,str) and re.fullmatch(r"[1-9]\d{2,3}x[1-9]\d{2,3}",s) for s in d["sizes"])
          and len(set(d["sizes"]))==len(d["sizes"]),"Укажи разные размеры, например 390x844 и 1280x720")
    _need(isinstance(d.get("steps"),list),"Укажи steps, для статики пустой массив")
    for step in d["steps"]:
        _fields(step,"selector expect")


def _init(args):
    draft=dict(profile=args.profile,mode=args.mode,brief=args.brief,author="",audience="",goal="",
               emotion="",material="",typography="",sample="",palette="",graphics="",preserve="",
               sources=[dict(source="",observation="",apply="",limit="") for _ in range(2 if args.mode=="fresh" else 1)],
               routes=[dict(name="",focus="",flow="",risk="") for _ in range(2 if args.mode=="fresh" else 1)],
               selected="",reason="",sizes=["390x844","1280x720"],steps=[])
    args.folder.mkdir(parents=True,exist_ok=True)
    _save(args.folder/"direction.json",draft)
    return {"next":"Заполни direction.json, затем выполни studio check"}


def _latest(folder):
    dirs=sorted(p for p in folder.glob("v[0-9][0-9][0-9]") if p.is_dir())
    return dirs[-1] if dirs else None


def _validate_run(folder):
    record=_read(folder/"record.json")
    _need(re.fullmatch(r"v\d{3}",folder.name),"Укажи папку версии")
    expected=hashlib.sha256(json.dumps([int(folder.name[1:]),record["hashes"]],sort_keys=True).encode()).hexdigest()[:20]
    _need(record.get("id")==expected, "Изменён список материалов проверки")
    for rel,digest in record["hashes"].items():
        _need(folder.resolve() in (folder/rel).resolve().parents, "Недопустимый путь снимка")
        _need((folder/rel).is_file() and _hash(folder/rel)==digest, "Изменён материал проверки " + rel)
    return record


def _render(args,d,data):
    root=args.folder
    prev=_latest(root)
    number=1
    if prev:
        before=_validate_run(prev)
        old=_read(prev/"direction.json")
        _need(all(old[k]==d[k] for k in ("brief","profile","sizes","steps")), "Для другого сценария создай новый каталог")
        _need(_status(prev)["stage"]!="review" and args.change.strip(), "Сначала проведи ревью и опиши правку в --change")
        _need(_hash(args.html)!=before["source"] or args.repeat,"Исходник не изменился. При изменении зависимостей добавь --repeat")
        number=int(prev.name[1:])+1
    _need(number<1000,"Создай новый каталог исследования")
    out=root/("v%03d"%number)
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        stage=Path(tmp)/"round"
        packet=stage/"critic"
        packet.mkdir(parents=True)
        source=_hash(args.html)
        _save(stage/"direction.json",d)
        config=dict(page=str(args.html.resolve()),output=str(packet.resolve()),sizes=d["sizes"],steps=d["steps"])
        result=subprocess.run(["node","-"],input=("const request="+json.dumps(config)+";\n"+data["studio_capture"]).encode(),
                              capture_output=True)
        _need(result.returncode==0,result.stderr.decode("utf8","replace")[:1300])
        _need(source==_hash(args.html),"Исходник изменился во время съёмки")
        report=_read(packet/"report.json")
        _save(packet/"brief.json",dict(brief=d["brief"],sizes=d["sizes"],steps=d["steps"]))
        hashes={p.relative_to(stage).as_posix():_hash(p) for p in stage.rglob("*") if p.is_file()}
        ticket=hashlib.sha256(json.dumps([number,hashes],sort_keys=True).encode()).hexdigest()[:20]
        _save(stage/"record.json",dict(id=ticket,hashes=hashes,source=source,change=args.change))
        _save(packet/"feedback.json",dict(id=ticket,reviewer="",kind="independent",verdict="",
              art="",ux="",typography="",qa="",evidence=[],issues=[]))
        stage.rename(out)
    return dict(folder=str(out/"critic"),id=ticket,technical=report["errors"],next="review")


def _review(path,feedback,save=True):
    record=_validate_run(path)
    _need(feedback.get("id")==record["id"],"Отзыв от другого показа")
    _fields(feedback,"reviewer kind verdict art ux typography qa")
    _need(feedback["kind"] in ("self","independent"),"Проверь вид ревью")
    _need(feedback["verdict"] in ("revise","accept"),"Выбери revise или accept")
    author=_read(path/"direction.json")["author"]
    if feedback["kind"]=="independent":
        _need(author.strip().casefold()!=feedback["reviewer"].strip().casefold(),"Отметь собственную проверку как self")
    report=_read(path/"critic/report.json")
    frames={s["image"] for s in report["states"]}
    evidence=feedback.get("evidence")
    _need(isinstance(evidence,list) and all(isinstance(e,str) for e in evidence) and
          set(evidence)==frames,"Перечисли все просмотренные снимки, включая состояния после действий")
    issues=feedback.get("issues")
    _need(isinstance(issues,list),"Укажи список issues")
    for item in issues:
        _fields(item,"image observation impact fix")
        _need(item["image"] in frames,"Замечание без соответствующего снимка")
    if feedback["verdict"]=="accept":
        _need(not issues and not report["errors"],"Остались замечания или ошибки сценария")
    else:
        _need(issues,"Укажи хотя бы одно изменение")
    if save:
        _save(path/"decision.json",feedback)
    return dict(id=record["id"],stage="revise" if feedback["verdict"]=="revise" else
                ("self-reviewed" if feedback["kind"]=="self" else "peer-reviewed"),designerApproval=None)


def _status(path):
    record=_validate_run(path)
    decision=path/"decision.json"
    if not decision.exists():
        return dict(id=record["id"],stage="review")
    return _review(path,_read(decision),save=False)


def _compare(dirs):
    groups={}
    for path in dirs:
        _validate_run(path)
        for state in _read(path/"critic/report.json")["states"]:
            if state["step"]: continue
            for key in ("layout","typePair","palette","treatment"):
                v=state[key]
                if v:
                    groups.setdefault((state["size"],key,v),set()).add(str(path.resolve()))
    return dict(compared=len(set(p.resolve() for p in dirs)),repeated=[
        dict(size=k[0],feature=k[1],value=k[2],rounds=sorted(v))
        for k,v in groups.items() if len(v)>1])


def studio_cli(argv, data):
    parser=argparse.ArgumentParser(prog="desrid_design.py studio",description="Выбор направления и проверка результата")
    sub=parser.add_subparsers(dest="action",required=True)
    for name in ("init","check","render","review","status"):
        p=sub.add_parser(name)
        p.add_argument("folder",type=Path)
        if name=="init":
            p.add_argument("--profile",choices=data["profiles"],required=True)
            p.add_argument("--brief",required=True)
            p.add_argument("--mode",choices=("fresh","system"),default="fresh")
        if name=="render":
            p.add_argument("html",type=Path)
            p.add_argument("--change",default="")
            p.add_argument("--repeat",action="store_true")
        if name=="review":
            p.add_argument("feedback",type=Path)
    p=sub.add_parser("compare")
    p.add_argument("rounds",type=Path,nargs="+")
    p=sub.add_parser("learn")
    p.add_argument("file",type=Path)
    p.add_argument("input",type=Path)
    p.add_argument("--review",type=Path)
    p.add_argument("--context",type=Path)
    args=parser.parse_args(argv)
    if args.action=="learn":
        result=_learn(args,data)
    elif args.action=="compare":
        _need(len({p.resolve() for p in args.rounds})>=2,"Нужны разные раунды")
        result=_compare(args.rounds)
    elif args.action=="init":
        result=_init(args)
    elif args.action in ("review","status"):
        path=_latest(args.folder)
        _need(path,"Сначала сделай снимки")
        result=_status(path) if args.action=="status" else _review(path,_read(args.feedback))
    else:
        d=_read(args.folder/"direction.json")
        _direction(d,data)
        result=_render(args,d,data) if args.action=="render" else dict(valid=True,selected=d["selected"])
    print(json.dumps(result,ensure_ascii=False,indent=2))
