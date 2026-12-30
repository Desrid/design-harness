"""Evidence and design feedback for the portable Desrid CLI."""
import argparse
import hashlib
import json
import re
import subprocess
import tempfile
import secrets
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
    details=row.get("details",[])
    _need(isinstance(details,list),"details должен быть списком")
    for item in details:
        _fields(item,"variant feature effect")
        _need(item["variant"] in ("A","B","C","all") and item["effect"] in ("сохранить","избегать"),
              "Проверь вариант и оценку детали")
        _need(row["quote"].strip() and item["feature"] in row["quote"],"Деталь должна быть фрагментом цитаты")
    for k in ("probe","pair"):
        if k in row:
            _fields(row,k)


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
    _memory_rows=_memory(path)
    for pos, r in enumerate(_memory_rows):
        if r["profile"] != profile or not r["quote"].strip():
            continue
        hits = sum(any(w.startswith(t.casefold().replace("ё","е")) for w in words)
                   for t in set(r["topics"]))
        if hits:
            eligible.append((hits, pos, r))
    picked,seen=[],set()
    for _,_,r in sorted(eligible,reverse=True):
        source=r.get("pair",r["id"])
        if source in seen:
            continue
        seen.add(source)
        picked.append(r)
        if len(picked)==2:
            break
    result=[]
    for r in picked:
        details=[dict(detail,sourceId=x["id"],choice=x["choice"],sourceQuote=x["quote"])
                 for x in _memory_rows if x.get("pair",x["id"])==r.get("pair",r["id"])
                 for detail in x.get("details",[])]
        result.append(dict(r,details=details) if details else r)
    return result


def _ballot(review,votes,meta,pair=None):
    tasks=review.get("tasks")
    _need(isinstance(tasks,list) and tasks and isinstance(votes,dict) and isinstance(votes.get("votes"),dict),"Проверь задания и оценки")
    for t in tasks:
        _fields(t,"id")
        _need(isinstance(t.get("answers"),dict) and set(t["answers"])==set("ABC") and
              (t.get("title") or t.get("brief")), "Проверь содержание заданий")
    source=json.dumps(tasks,ensure_ascii=False,sort_keys=True,separators=(",",":"))
    _need(votes.get("round")==review.get("round")==hashlib.sha256(source.encode()).hexdigest()[:16],
          "Оценки от другого показа")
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
        details=context.get("details",{})
        _need(isinstance(details,dict),"details в разметке должны быть привязаны к идентификатору показа")
        if review["round"] in details:
            row["details"]=details[review["round"]]
            _feedback(row)
        if pair:
            if not row["quote"].strip():
                continue
            row["pair"]=pair+"-"+i
        if context.get("probe") and row["quote"].strip():
            row["probe"]=context["probe"]
            _feedback(row)
        rows.append(row)
    return rows


def _learn(args, data):
    _need(bool(args.review)==bool(args.context),"Для бюллетеня укажи --review и --context вместе")
    _need(not args.after or args.review,"Укажи --review и --context для парного показа")
    if not args.review:
        incoming=_memory(args.input)
    else:
        doc,review,meta=map(_read,(args.input,args.review,args.context))
        if args.after:
            after=_read(args.after)
            rounds=doc.get("rounds")
            _need(doc.get("schema")=="desrid-pair/1" and isinstance(rounds,list) and len(rounds)==2,
                  "Нужны два этапа desrid-pair/1")
            _fields(review,"round")
            _fields(after,"round")
            pair=hashlib.sha256((review["round"]+"-"+after["round"]).encode()).hexdigest()[:16]
            _need(doc.get("id")==pair and review["round"]!=after["round"], "Проверь идентификатор серии")
            incoming=_ballot(review,rounds[0],meta,pair)+_ballot(after,rounds[1],meta,pair)
            def briefs(r):
                return {t["id"]:(t.get("title"),t.get("brief"),t.get("sizes")) for t in r["tasks"]}
            _need(briefs(review)==briefs(after),"Этапы содержат разные задания")
        else:
            incoming=_ballot(review,doc,meta)
        _need(incoming,"Нет выбранных вариантов или комментариев к парному показу")
    old = _memory(args.file) if args.file.exists() else []
    by_id = {r["id"]:r for r in old}
    for r in incoming:
        _need(r["profile"] in data["profiles"], "Неизвестный профиль")
        prev=by_id.get(r["id"])
        if prev and prev.get("details") and "details" not in r:
            r=dict(r,details=prev["details"])
        _need(prev is None or prev==r or ("details" not in prev and prev=={k:v for k,v in r.items() if k!="details"}),
              "Конфликт id " + r["id"])
        by_id[r["id"]] = r
    rows = list(by_id.values())
    enriched=sum(bool(by_id[r["id"]].get("details")) and not r.get("details") for r in old)
    if (len(rows)>len(old) or enriched) and not args.preview:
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
    return {"detailUpdates":enriched,"added":0 if args.preview else len(rows)-len(old),"newItems":len(rows)-len(old),"preview":args.preview,
            "total":len(rows),"withComment":sum(bool(r["quote"].strip()) for r in rows),
            "topicMentions":tags}


def _six(d):
    return d.get("schema")=="desrid-direction/6"


_INTERACTIVE = {"dashboard","product","mobile","editor","widget","commerce","localization"}


def _flow_steps(steps):
    _need(isinstance(steps,list),"steps должен быть списком")
    for step in steps:
        _fields(step,"selector expect")
        action=step.get("action","click")
        _need(action in ("click","fill","press"),"Разрешены click, fill, press")
        _need(set(step)<={"action","selector","expect","checks","input","key","phase","group","motion"},"Лишнее поле шага")
        _need(("input" in step)==(action=="fill") and ("key" in step)==(action=="press"),"Для fill нужен input, для press нужен key")
        if action=="fill":
            _need(isinstance(step["input"],str),"input должен быть строкой")
        if action=="press":
            _fields(step,"key")
        checks=step.get("checks")
        _need(isinstance(checks,list) and checks,"Каждому шагу нужны адресные проверки")
        for check in checks:
            _fields(check,"selector")
            keys=set(check)-{"selector","role"}
            _need(keys and keys<={"value","exact","text","hidden","focused","pressed","disabled"},"Укажи результат проверки")
            for key in keys:
                _need(isinstance(check[key],str if key in ("text","exact","value") else bool),"Проверь тип "+key)
            _need(not check.get("hidden") or keys=={"hidden"},"Скрытый узел проверяется отдельно")
            if "text" in check:
                _fields(check,"text")
            if "role" in check:
                _need(check["role"] in ("object","result","stored","draft","error"),"Неизвестная роль проверки")
                _need(len(keys & {"exact","value"})==1 and any(isinstance(check.get(k),str) and check[k].strip() for k in ("exact","value")),
                      "Для смысловой роли нужен точный текст exact или value")
        if "motion" in step:
            m=step["motion"]
            _fields(m,"target")
            _need(type(m.get("ms")) is int and 80<=m["ms"]<=10000,"motion.ms от 80 до 10000")
            if "track" in m:
                _fields(m,"track")
        if "group" in step:
            group=step["group"]
            _fields(group,"input apply effect")
            _need(set(group)=={"input","apply","effect"} and len(set(group.values()))==3,"Раздели поле, действие и эффект")


def _flow(d,steps):
    _flow_steps(steps)
    spec=d.get("flow")
    _fields(spec,"mode operation")
    mode=spec["mode"]
    _need(mode in ("edit","instant","browse","static"),"Выбери тип сценария")
    if mode=="static":
        _need(not steps and d["profile"] not in _INTERACTIVE,"Для рабочего интерфейса нужен сценарий")
        return []
    _need(steps,"Запиши последовательность действий")
    phases=[]
    milestones=[]
    for step in steps:
        phase=step.get("phase","step")
        _need(phase in ("step","invalid","draft","commit","next","undo","open"),"Неизвестная фаза")
        if phase=="step":
            continue
        phases.append(phase)
        roles={c["role"]:c["selector"] for c in step["checks"] if "role" in c}
        _need(len(roles)==sum("role" in c for c in step["checks"]),"Повтор смысловой роли")
        required={"invalid":{"error","stored"},"draft":{"draft","stored"},"commit":{"object","result"},
                  "next":{"object","result"},"undo":{"object","result"},"open":{"object"}}[phase]
        _need(required<=set(roles) and len({roles[r] for r in required})==len(required),
              phase+" — покажи раздельно "+", ".join(sorted(required)))
        values={c["role"]:c.get("value",c.get("exact")) for c in step["checks"] if c.get("role") in required}
        if phase=="draft" and milestones and milestones[-1][0]=="invalid":
            _need(values["stored"]==milestones[-1][1]["stored"],"До подтверждения исходная запись должна сохраниться")
        if phase=="next" and milestones:
            _need(values!=milestones[-1][1],"Проверь другой объект или изменившийся результат")
        milestones.append((phase,values))
        if phase=="next":
            _need(any(c.get("focused") is True for c in step["checks"]),"Проверь фокус на следующей операции")
        if phase=="draft":
            _need("group" in step,"Свяжи ввод, действие и эффект через group")
    required={"edit":["draft","commit","next"],"instant":["commit","next"],"browse":["open","next"]}[mode]
    for flag in ("invalid","undo"):
        _need(type(spec.get(flag)) is bool,"Отметь применимость flow."+flag)
    if spec["invalid"]:
        required.insert(0,"invalid")
    if spec["undo"]:
        required.append("undo")
    stream=iter(phases)
    _need(all(k in stream for k in required),"Сценарий должен содержать по порядку "+" → ".join(required))
    if mode=="browse":
        _need(not any(s.get("action")=="fill" for s in steps),"Для формы выбери edit или instant")
    return milestones


def _evidence6(d):
    flow=_flow(d,d["steps"])
    if not _fresh(d):
        return
    for ref in d["sources"]:
        _fields(ref,"evidence")
        _need(ref["evidence"] in ("observed","recording","description"),"Укажи вид доказательства источника")
        if ref["role"]=="task":
            _fields(ref,"operation response")
            _need(_identity(ref["operation"])==_identity(d["flow"]["operation"]),
                  "Основной аналог должен показывать ту же операцию")
        if ref["evidence"]!="description":
            _fields(ref,"proof")
    for route in d["routes"]:
        _fields(route,"method")
        if "steps" in route:
            _need(_flow(d,route["steps"])==flow,"У вариантов должны совпадать контрольные этапы")
    _need(len({_identity(r["method"]) for r in d["routes"]})==3,"Сравни три способа решить задачу")


def _provisional(d):
    return _six(d) and _fresh(d) and not any(
        r["role"]=="task" and r["evidence"] in ("observed","recording") for r in d["sources"])


def _disposition(d,report,form,prior=()):
    _fields(form,"hierarchyProof")
    risks=form.get("risks")
    _need(isinstance(risks,list) and risks,"Разбери хотя бы один риск проверяемого решения")
    for item in prior:
        _need(any(isinstance(r,dict) and r.get("kind")==item["kind"] and r.get("observation")==item["observation"]
                  for r in risks),"Закрой замечание прежней версии — "+item["observation"])
    for risk in risks:
        _fields(risk,"kind outcome observation resolution")
        kind=risk["kind"]
        _need(kind in ("write","state","interaction","visual"),"Укажи тип риска")
        _need(risk["outcome"] in ("fixed","disproved","limited"),"Открытый риск требует повторной проверки")
        if risk["outcome"]=="limited":
            _need(kind=="visual","Ограничение допустимо только для визуального предпочтения")
        step=risk.get("step")
        _need(type(step) is int and 0<=step<=len(d["steps"]),"Укажи номер шага для доказательства")
        views=[s for s in report["states"] if s["step"]==step]
        _need({s["size"] for s in views}==set(d["sizes"]),"Нужен проверенный кадр каждого размера")
        if kind!="visual":
            _need(step and all(s["checks"] and all(c["pass"] for c in s["checks"]) for s in views),
                  "Для риска поведения нужен успешный шаг")
            if kind in ("write","state"):
                allowed=("commit","next","undo") if kind=="write" else ("draft","invalid","commit","next","undo")
                _need(all(s["phase"] in allowed for s in views),"Покажи соответствующий этап сценария")


def _replay(args,data):
    spec=_read(args.scenario)
    _flow_steps(spec.get("steps"))
    _need(spec["steps"] and args.html.is_file(),"Нужен HTML и непустой сценарий")
    if "flow" in spec:
        _flow(dict(spec,profile=spec.get("profile","product")),spec["steps"])
    _need(len(set(args.sizes))==len(args.sizes) and all(re.fullmatch(r"[1-9]\d{2,3}x[1-9]\d{2,3}",s) for s in args.sizes),"Проверь размеры")
    _need(not args.out.exists(),"Выбери новый каталог для отчёта")
    args.out.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.out.parent) as tmp:
        stage=Path(tmp)/"run"
        stage.mkdir()
        source=_hash(args.html)
        req=dict(replay=True,page=str(args.html.resolve()),output=str(stage.resolve()),sizes=args.sizes,steps=spec["steps"])
        proc=subprocess.run(["node","-"],input=("const request="+json.dumps(req)+";\n"+data["studio_capture"]).encode(),capture_output=True)
        _need(proc.returncode==0,proc.stderr.decode("utf8","replace")[:1300])
        _need(source==_hash(args.html),"Во время проверки изменился файл")
        report=_read(stage/"report.json")
        _save(stage/"scenario.json",dict(source=source,scenario=spec))
        stage.rename(args.out)
    return dict(passed=report["passed"],report=str(args.out/"report.json"),
                errors={v["size"]:v["errors"] for v in report["views"] if v["errors"]})


def _concept(d):
    return d.get("schema") in ("desrid-direction/5","desrid-direction/6") and d.get("mode")=="fresh"


def _check_concept(item,decision):
    _fields(item,"identity loss argument")
    _need(item["identity"] in ("specific","unclear","replaceable"),"Проверь индивидуальность идеи")
    if item["identity"]=="replaceable":
        _need(decision=="reject","Взаимозаменяемая идея требует отказа")
    if decision=="pass":
        _need(item["identity"]=="specific","До допуска покажи связь с предметом")


def _bench(d):
    return d.get("schema") in ("desrid-direction/4","desrid-direction/5","desrid-direction/6") and d.get("mode")=="fresh"


def studio_taste(doc,data,profile=None):
    """Only explicit choices are carried over, scoped by the observed work."""
    known={r["id"]:r for r in data["benchmarks"]}
    rows=doc.get("items")
    _need(doc.get("schema")=="desrid-taste/1" and isinstance(rows,list) and rows,"Нужны оценки desrid-taste/1")
    seen=set()
    out=[]
    for row in rows:
        _fields(row,"id overall")
        key=row["id"]
        _need(key in known and key not in seen,"Проверь повтор или неизвестную работу "+key)
        seen.add(key)
        _need(row["overall"] in ("yes","mixed","no"),"Проверь общую оценку")
        parts=row.get("aspects",{})
        _need(isinstance(parts,dict) and set(parts)<={"composition","type","color","art"}
              and all(x in ("keep","avoid","neutral") for x in parts.values()),"Проверь оценки деталей")
        note=row.get("note","")
        _need(isinstance(note,str) and len(note)<=1500,"Проверь комментарий")
        ref=known[key]
        if profile is None or profile in ref["profiles"]:
            out.append(dict(id=key,work=ref["name"],view=ref["title"],overall=row["overall"],aspects=parts,note=note))
    return out


def _study(d):
    refs=d["sources"]
    for r in refs:
        _fields(r,"work view role criterion")
        _need(r["role"] in ("task","contrast"),"Выбери task или contrast")
    _need({r["role"] for r in refs}=={"task","contrast"},"Нужны аналог задачи и контрастный пример")
    _need(len({_identity(r["work"]) for r in refs})==len(refs),"Укажи разные работы")
    fonts=d.get("fontTrials")
    _need(isinstance(fonts,list) and len(fonts)>=2,"Сравни две гарнитуры на sample")
    for f in fonts:
        _fields(f,"family source proof")
    names={_identity(f["family"]) for f in fonts}
    _need(len(names)==len(fonts),"Сравни разные гарнитуры")
    for r in d["routes"]:
        _fields(r,"hierarchy family paletteRole medium")
        _need(_identity(r["family"]) in names,"Гарнитура должна пройти пробу")
        _need(r["medium"] in ("photo","illustration","generated","3d","type","interface","mixed","none"),
              "Укажи способ работы с графикой")


def _fresh(d):
    return d.get("schema") in ("desrid-direction/3","desrid-direction/4","desrid-direction/5","desrid-direction/6") and d.get("mode")=="fresh"


def _route_map(d):
    """Compare the declared reading order independently of font and paint."""
    routes=d["routes"]
    modern=d.get("schema") in ("desrid-direction/2","desrid-direction/3","desrid-direction/4","desrid-direction/5","desrid-direction/6")
    _need(d.get("schema") in (None,"desrid-direction/1","desrid-direction/2","desrid-direction/3","desrid-direction/4","desrid-direction/5","desrid-direction/6"),"Неизвестный формат направления")
    if not modern:
        return {"legacy":True,"note":"Старый формат. Сравнение силуэтов не проводилось."}
    if d["mode"]=="system":
        return {"preserve":d["preserve"]}
    def norm(s):
        return " ".join(re.findall(r"[^\W_]+",s.casefold().replace("ё","е")))
    signatures=[]
    for r in routes:
        _fields(r,"silhouette")
        order=r.get("order")
        _need(isinstance(order,list) and len(order)>=2 and all(isinstance(s,str) and norm(s) for s in order),
              "Укажи order из смысловых ролей, например предмет, условие, действие")
        roles=tuple(norm(x) for x in order)
        _need(len(set(roles))>=2,"Нужны разные смысловые роли")
        signatures.append((norm(r["focus"]),roles,norm(r["silhouette"])))
    for i,(focus,roles,shape) in enumerate(signatures):
        _need(focus and shape,"Опиши доминанту и форму")
        for f,r,s in signatures[:i]:
            _need(roles!=r and (focus!=f or shape!=s),
                  "Схемы слишком близки. Измени порядок чтения и доминанту или силуэт")
    if _fresh(d):
        _need(len(routes)==3,"Подготовь три направления")
        for r in routes:
            _fields(r,"html typeSample colorSource artRole")
        _need(len({r["html"] for r in routes})==3,"Для каждой концепции нужен свой эскиз")
        _need(len({norm(r["silhouette"]) for r in routes})==3,"Разведи силуэты")
        _need(len({norm(r["focus"]) for r in routes})==3,"Разведи доминанты")
        _need(len({frozenset(s[1]) for s in signatures})==1,"Сравни один набор смысловых ролей")
    else:
        _fields(d,"tradeoff")
    return {"routes":len(routes),"distinctOrders":len(set(x[1] for x in signatures)),
            "tradeoff":d.get("tradeoff","")}


def _direction(d, data):
    _fields(d,"brief profile author audience goal emotion material sample")
    if not _fresh(d):
        _fields(d,"typography palette graphics selected reason")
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
    if not _fresh(d):
        _need(d["selected"] in [r["name"] for r in routes],"Укажи выбранное направление")
    _need(isinstance(d.get("sizes"),list) and len(d["sizes"])>=2 and
          all(isinstance(s,str) and re.fullmatch(r"[1-9]\d{2,3}x[1-9]\d{2,3}",s) for s in d["sizes"])
          and len(set(d["sizes"]))==len(d["sizes"]),"Укажи разные размеры, например 390x844 и 1280x720")
    _need(isinstance(d.get("steps"),list),"Укажи steps, для статики пустой массив")
    _need(isinstance(d.get("subject",""),str),"subject должен быть CSS-селектором")
    if d.get("schema") in ("desrid-direction/2","desrid-direction/3","desrid-direction/4","desrid-direction/5","desrid-direction/6") and d["profile"] in ("product","mobile","dashboard","commerce","editor","widget"):
        _need(d["steps"] and all(isinstance(s,dict) and s.get("checks") for s in d["steps"]),
              "Для продуктового сценария добавь шаги с проверкой конкретного элемента в checks")
    if _six(d):
        _evidence6(d)
    for step in d["steps"]:
        _fields(step,"selector expect")
        _need(isinstance(step.get("checks",[]),list),"checks должен быть списком")
        if not _six(d):
            _need(step.get("action","click")=="click","Для ввода нужен формат /6")
        for check in ([] if _six(d) else step.get("checks",[])):
            _fields(check,"selector")
            fields=set(check)-{"selector"}
            _need(fields and fields<={"text","value","focused","disabled","pressed","hidden"},"Проверь поля checks")
            for k in fields:
                _need(isinstance(check[k],str if k in ("text","value") else bool),"Проверь тип "+k)
            _need(not check.get("hidden") or fields=={"hidden"},"Для скрытого элемента оставь только hidden")
        if not _six(d) and "motion" in step:
            m=step["motion"]
            _fields(m,"target")
            _need(type(m.get("ms")) is int and 80<=m["ms"]<=10000,"motion.ms от 80 до 10000")
            if "track" in m:
                _fields(m,"track")
    if _bench(d):
        _study(d)
    if _concept(d):
        for route in routes:
            _fields(route,"idea substitute")
        _need(len({_identity(r["idea"]) for r in routes})==len(routes),"Разведи идеи по свойствам продукта")
    return _route_map(d)


def _init(args):
    draft=dict(schema="desrid-direction/3",profile=args.profile,mode=args.mode,brief=args.brief,author="",audience="",goal="",
               emotion="",material="",typography="",sample="",palette="",graphics="",preserve="",
               sources=[dict(source="",observation="",apply="",limit="") for _ in range(2 if args.mode=="fresh" else 1)],
               routes=[dict(name="",focus="",flow="",risk="",silhouette="",order=[]) for _ in range(2 if args.mode=="fresh" else 1)],
               tradeoff="",subject="",
               selected="",reason="",sizes=["390x844","1280x720"],steps=[])
    draft["schema"]="desrid-direction/6"
    draft["flow"]=dict(mode="edit" if args.profile in _INTERACTIVE else "static",operation="",invalid=False,undo=False)
    if args.mode=="fresh":
        for ref,role in zip(draft["sources"],("task","contrast")):
            ref.update(work="",view="",role=role,criterion="",evidence="description",proof="")
            if role=="task":
                ref.update(operation="",response="")
        draft["fontTrials"]=[dict(family="",source="",proof="") for _ in range(2)]
        draft["routes"]=[dict(idea="",substitute="",method="",hierarchy="",family="",paletteRole="",medium="",name="",focus="",flow="",risk="",silhouette="",order=[],html=k+".html",
                              typeSample="",colorSource="",artRole="") for k in "ABC"]
        for key in ("typography","graphics","palette","selected","reason","tradeoff"):
            draft.pop(key)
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


def _gate_config(file):
    cfg=_read(file) if file else {}
    _need(set(cfg)<={"layers","controls","entry","spacing"},"Неизвестный параметр приёмки")
    for k in ("entry","controls"):
        if k in cfg:
            _need(isinstance(cfg[k],list) and cfg[k] and all(isinstance(s,str) and s.strip() for s in cfg[k]),"Нужны селекторы "+k)
    if "layers" in cfg:
        spec=cfg["layers"]
        _need(isinstance(spec,dict) and set(spec)<={"anchors","cases","settleMs","tolerance"},"Проверь layers")
        for k in ("anchors","cases"):
            _need(isinstance(spec.get(k),list) and spec[k],"Заполни layers."+k)
        _need(all(isinstance(a,str) and a.strip() for a in spec["anchors"]),"Проверь опорные элементы")
        for c in spec["cases"]:
            _fields(c,"name open layer close")
        spec.setdefault("settleMs",350)
        spec.setdefault("tolerance",0.5)
        _need(type(spec["settleMs"]) is int and 100<=spec["settleMs"]<=10000 and
              type(spec["tolerance"]) in (int,float) and 0<=spec["tolerance"]<=0.5,"Проверь длительность и допуск")
    if "spacing" in cfg:
        s=cfg["spacing"]
        _need(isinstance(s,dict) and re.fullmatch(r"#[a-fA-F0-9]{6}",str(s.get("background"))) and
              isinstance(s.get("groups"),list) and s["groups"],"Нужны фон и группы spacing")
        for g in s["groups"]:
            _fields(g,"name axis")
            _need(g["axis"] in ("x","y"),"Нужна ось x или y")
            for prop in ("minWidth","maxWidth","minDelta","maxOuter","minInner","maxInner"):
                if prop in g:
                    _need(type(g[prop]) in (int,float) and 0<=g[prop]<float("inf"),"Проверь spacing."+prop)
            _need(g.get("minInner",0)<=g.get("maxInner",float("inf")),"Проверь пределы внутреннего отступа")
            for k in ("inner","outer"):
                _need(isinstance(g.get(k),list) and len(g[k])==2 and all(isinstance(a,str) and a.strip() for a in g[k]),"Нужна пара "+k)
    return cfg


def _preflight(args,data):
    _need(args.html.is_file(),"Нужен локальный HTML")
    _need(len(set(args.sizes))==len(args.sizes) and all(re.fullmatch(r"[1-9]\d{2,3}x[1-9]\d{2,3}",s) for s in args.sizes),"Проверь размеры")
    cfg=_gate_config(args.config)
    _need(not args.out.exists(),"Выбери новый каталог для отчёта")
    args.out.parent.mkdir(exist_ok=True,parents=True)
    source=_hash(args.html)
    with tempfile.TemporaryDirectory(dir=args.out.parent) as tmp:
        stage=Path(tmp)/"preflight"
        stage.mkdir()
        request=dict(preflight=True,source=source,page=str(args.html.resolve()),output=str(stage.resolve()),sizes=args.sizes,
                     rules=data["acceptance"],gate=cfg)
        result=subprocess.run(["node","-"],input=("const request="+json.dumps(request)+";\n"+data["studio_capture"]).encode(),capture_output=True)
        _need(result.returncode==0,result.stderr.decode("utf8","replace")[:1300])
        report=_read(stage/"report.json")
        _need(source==_hash(args.html),"Файл изменился в процессе проверки")
        stage.rename(args.out)
    return dict(stage="blocked" if report["blockers"] else "manual-review",report=str(args.out/"report.json"),
                blockers=report["blockers"])


def _gate_form(gate,sizes):
    return {r["id"]:{size:dict(image="",observation="",decision="") for size in sizes} for r in gate["rules"]}


def _gate_accept(direction,report,form):
    gate=report["acceptance"]
    _need(form["kind"]=="independent","Для приёмки нужен независимый рецензент")
    _need(not gate["blockers"],"Показ заблокирован. Исправь замечания или восполни проверки и пересними сборку")
    sizes=direction["sizes"]
    _need([(r["size"],r["mode"]) for r in gate["checks"]]==[(s,m) for s in sizes for m in ("classic","overlay")],
          "Нет проверок обоих режимов полосы")
    checks=form.get("acceptance")
    keys={r["id"] for r in gate["rules"]}
    _need(isinstance(checks,dict) and set(checks)==keys,"Не все правила проверены")
    proof={s:{x["image"] for x in report["states"] if x["size"]==s} for s in sizes}
    for key,views in checks.items():
        _need(isinstance(views,dict) and set(views)==set(sizes),"Нужны все размеры для "+key)
        for size,row in views.items():
            _fields(row,"image observation decision")
            _need(row["image"] in proof[size],"Нужен кадр соответствующего размера")
            _need(row["decision"]=="pass","Не пройдено правило "+key)
            if key=="spacing":
                _need(size+"-spacing.spacing.svg" in gate["files"],"Нужна разметка интервалов")
    craft=form.get("quality")
    _fields(craft,"level reference difference behavior" if _six(direction) else "level reference difference behavior risk")
    _need(craft["level"]=="ready","Эскиз ниже уровня показа")
    _need(craft["reference"] in [r.get("work") or r["source"] for r in direction["sources"]],"Сверь качество с работой из задания")
    _need("systemSelect" not in gate["config"],"Пересними макет без системных списков")
    _need(craft.get("motion") in ("instant","demonstrated"),"Оцени связь действия с идеей")
    if direction.get("interaction",{}).get("motion")=="sequence":
        _need(craft["motion"]=="demonstrated","Нужна проверка заявленного перехода")
    if craft["motion"]=="demonstrated":
        _need(report.get("motion"),"Для значимого движения нужен сценарий motion")
    if any(r["inventory"]["controls"] for r in gate["checks"]):
        _need(direction["steps"] and all(s.get("checks") for s in direction["steps"]),"Нужны действия и проверки результата")



def _render(args,d,data):
    root=args.folder
    if _fresh(d):
        d=_approved(root,d)
    prev=_latest(root)
    prior=[]
    number=1
    if prev:
        before=_validate_run(prev)
        old=_read(prev/"direction.json")
        _need(not _six(old) or (_six(d) and old["flow"]==d["flow"]),"Сохрани формат и сценарий 6.0")
        _need(all(old.get(k,"")==d.get(k,"") for k in ("brief","profile","sizes","steps","subject")), "Для другого сценария создай новый каталог")
        _need(_status(prev)["stage"]!="restart","После отклонения концепции начни новое исследование с тем же брифом")
        _need(_status(prev)["stage"]!="review" and args.change.strip(), "Сначала проведи ревью и опиши правку в --change")
        if _six(old) and _read(prev/"decision.json")["verdict"]=="revise":
            prior=_read(prev/"critic/brief.json").get("prior",[])
            for issue in _read(prev/"decision.json")["issues"]:
                item={k:issue[k] for k in ("kind","observation")}
                if item not in prior:
                    prior.append(item)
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
        config=dict(six=_six(d),concept=_concept(d),page=str(args.html.resolve()),output=str(packet.resolve()),sizes=d["sizes"],steps=d["steps"],
                    subject=d.get("subject","").strip())
        guarded=d["profile"] not in ("brand","deck","series")
        if guarded:
            config.update(gate=_gate_config(args.config),rules=data["acceptance"])
        result=subprocess.run(["node","-"],input=("const request="+json.dumps(config)+";\n"+data["studio_capture"]).encode(),
                              capture_output=True)
        _need(result.returncode==0,result.stderr.decode("utf8","replace")[:1300])
        _need(source==_hash(args.html),"Исходник изменился во время съёмки")
        report=_read(packet/"report.json")
        brief=dict(brief=d["brief"],sizes=d["sizes"],steps=d["steps"])
        if _six(d):
            brief.update(flow=d["flow"],standard="6.0",prior=prior)
        if guarded:
            brief.update(acceptance=data["acceptance"],sources=d["sources"],delivery=source)
            _need(report.get("acceptance"),"Нет отчёта обязательной приёмки")
        if _concept(d):
            route=next(r for r in d["routes"] if r["name"]==d["selected"])
            brief.update(idea=route["idea"],substitute=route["substitute"],keep=d["keep"])
            if "interaction" in d:
                brief["interaction"]=d["interaction"]
        _save(packet/"brief.json",brief)
        hashes={p.relative_to(stage).as_posix():_hash(p) for p in stage.rglob("*") if p.is_file()}
        ticket=hashlib.sha256(json.dumps([number,hashes],sort_keys=True).encode()).hexdigest()[:20]
        _save(stage/"record.json",dict(id=ticket,hashes=hashes,source=source,change=args.change))
        form=dict(id=ticket,reviewer="",kind="independent",verdict="",
                  art="",ux="",typography="",qa="",evidence=[],issues=[])
        if _concept(d):
            form.update(identity="",loss="",argument="",hierarchy="",color="")
        for field in ("surroundings","motion"):
            if report.get(field):
                form[field]=""
        if guarded:
            form.update(acceptance=_gate_form(report["acceptance"],d["sizes"]),
                        quality=dict(level="",reference="",difference="",behavior="",risk="",motion=""))
        if _six(d):
            if guarded:
                form["quality"].pop("risk")
            form.update(hierarchyProof="",risks=[dict(item,outcome="",resolution="",step=None)
                        for item in prior or [dict(kind="",observation="")]])
        _save(packet/"feedback.json",form)
        stage.rename(out)
    return dict(folder=str(out/"critic"),id=ticket,technical=report["errors"],
                motion=report.get("motion",[]),blockers=report.get("acceptance",{}).get("blockers",[]),
                next="revise" if report["errors"] or report.get("acceptance",{}).get("blockers") else "review")


def _review(path,feedback,save=True):
    record=_validate_run(path)
    _need(feedback.get("id")==record["id"],"Отзыв от другого показа")
    _fields(feedback,"reviewer kind verdict art ux typography qa")
    _need(feedback["kind"] in ("self","independent"),"Проверь вид ревью")
    direction=_read(path/"direction.json")
    verdict=feedback["verdict"]
    if _concept(direction):
        _need(verdict in ("revise","accept","restart"),"Выбери revise, accept или restart")
        _fields(feedback,"hierarchy color")
        _check_concept(feedback,{"accept":"pass","revise":"revise","restart":"reject"}[verdict])
        _need(verdict!="accept" or feedback["kind"]=="independent","Итоговый допуск требует независимого рецензента")
    else:
        _need(verdict in ("revise","accept"),"Выбери revise или accept")
    author=direction["author"]
    if feedback["kind"]=="independent":
        _need(_identity(author)!=_identity(feedback["reviewer"]),"Отметь собственную проверку как self")
    report=_read(path/"critic/report.json")
    frames={s["image"] for s in report["states"]}
    for field in ("surroundings","motion"):
        if report.get(field):
            _fields(feedback,field)
            frames.update(s["image"] for s in report[field])
    evidence=feedback.get("evidence")
    _need(isinstance(evidence,list) and all(isinstance(e,str) for e in evidence) and
          set(evidence)==frames,"Перечисли все просмотренные снимки, включая состояния после действий")
    issues=feedback.get("issues")
    _need(isinstance(issues,list),"Укажи список issues")
    for item in issues:
        _fields(item,"image observation impact fix")
        if _six(direction):
            _need(item.get("kind") in ("write","state","interaction","visual"),"Укажи вид замечания в kind")
        _need(item["image"] in frames,"Замечание без соответствующего снимка")
    if feedback["verdict"]=="accept":
        if _six(direction):
            _need(feedback["kind"]=="independent","Для 6.0 нужен независимый рецензент")
            _disposition(direction,report,feedback,_read(path/"critic/brief.json").get("prior",[]))
            if "acceptance" in report:
                _need(isinstance(feedback.get("quality"),dict) and "risk" not in feedback["quality"],"Разнеси замечания в risks")
        _need(not issues and not report["errors"],"Остались замечания или ошибки сценария")
        if "acceptance" in report:
            _gate_accept(direction, report, feedback)
        elif save and direction["profile"] not in ("brand","deck","series"):
            _need(False,"Архивный показ без приёмки 5.5. Сохрани его и пересними итоговый файл")
    else:
        _need(issues,"Укажи хотя бы одно изменение")
    if save:
        _save(path/"decision.json",feedback)
    return dict(id=record["id"],stage=verdict if verdict in ("revise","restart") else
                ("self-reviewed" if feedback["kind"]=="self" else "peer-reviewed"),designerApproval=None)


def _status(path):
    record=_validate_run(path)
    decision=path/"decision.json"
    if not decision.exists():
        return dict(id=record["id"],stage="review")
    status=_review(path,_read(decision),save=False)
    gate=_read(path/"critic/report.json").get("acceptance")
    status["acceptance"]=("6.0" if _six(_read(path/"direction.json")) else "5.5") if gate else "legacy-or-non-ui"
    return status


def _compare(dirs):
    groups={}
    layouts={}
    for path in dirs:
        _validate_run(path)
        direction=_read(path/"direction.json")
        for state in _read(path/"critic/report.json")["states"]:
            if state["step"]: continue
            layouts[(state["size"],str(path.resolve()))]=(state,direction)
            for key in ("layout","typePair","palette","treatment"):
                v=state[key]
                if v:
                    groups.setdefault((state["size"],key,v),set()).add(str(path.resolve()))
    pairs=[]
    for (size,left),(a,da) in layouts.items():
        for (size2,right),(b,db) in layouts.items():
            if size!=size2 or left>=right:
                continue
            same=[k for k in ("layout","typePair","treatment","zones","tones")
                  if a.get(k) and a[k]==b.get(k)]
            if a.get("palette") and a["palette"]==b.get("palette") and "tones" not in same:
                same.append("palette")
            if not ({"layout","zones"} & set(same) and len(same)>=3 and
                    {"typePair","tones","palette","treatment"} & set(same)):
                continue
            inherited="system" in (da["mode"],db["mode"])
            same_work=Path(left).parent==Path(right).parent
            pairs.append(dict(size=size,rounds=[left,right],matches=same,
                              context="revision" if same_work else "system" if inherited else "separate",
                              check="Сверь сохранённый эталон" if inherited or same_work else
                                    "Сопоставь силуэты без названий. Проверь, что отличает задачи."))
    return dict(compared=len(set(p.resolve() for p in dirs)),patterns=pairs,repeated=[
        dict(size=k[0],feature=k[1],value=k[2],rounds=sorted(v))
        for k,v in groups.items() if len(v)>1])


def _identity(name):
    return " ".join(name.casefold().split())


def _current_board(root):
    return max((p for p in root.glob("b[0-9][0-9][0-9]") if p.is_dir()),default=None)


def _sketches(root,d):
    pages={}
    for letter,route in zip("ABC",d["routes"]):
        p=(root/route["html"]).resolve()
        _need(root.resolve() in p.parents and p.is_file() and p.suffix.lower() in (".htm",".html"),
              "Нужен локальный HTML внутри проекта для "+letter)
        pages[letter]=dict(path=str(p),sha=_hash(p))
    _need(len({v["sha"] for v in pages.values()})==3,"Повтор файла эскиза")
    return pages


def _board_record(folder):
    _need(folder,"Сначала выполни studio board")
    record=_read(folder/"record.json")
    files=record["files"]
    _need(_ticket(folder.name,files)==record["id"],"Изменён состав материалов")
    for name,value in files.items():
        p=(folder/name).resolve()
        _need(folder.resolve() in p.parents and p.is_file() and _hash(p)==value,"Изменён материал "+name)
    return record


def _ticket(name,files):
    return hashlib.sha256(json.dumps([name,files],sort_keys=True).encode()).hexdigest()[:20]


def _board(args,d,data):
    root=args.folder
    _need(_fresh(d),"Для доски нужен новый язык формата desrid-direction/3–6")
    pages=_sketches(root,d)
    prev=_current_board(root)
    number=1
    carry=None
    if prev:
        number=int(prev.name[1:])+1
        status=_board_status(root)
        _need(status["stage"] in ("restart","revise") and args.change.strip(),
              "Нужен вердикт restart или revise и описание --change")
        before=_read(prev/"direction.json")
        _need(not _six(before) or _six(d),"Сохрани формат 6.0")
        if _six(before):
            _need(before["flow"]==d["flow"],"Не меняй проверяемую операцию")
        _need(not _concept(before) or _concept(d),"Сохрани проверку идеи")
        if _concept(before) and status["stage"]=="restart":
            previous={_identity(r["idea"]) for r in before["routes"]}
            _need(all(_identity(r["idea"]) not in previous for r in d["routes"]),"После restart замени сами идеи")
        _need(not _bench(before) or _bench(d),"Сохрани проверку по эталонам")
        _need(all(before[k]==d[k] for k in ("brief","profile","goal","sample","sizes","steps")),
              "Не меняй задачу и условия проверки")
        old=_read(prev/"sketches.json")
        stale=set(old.values()) & {x["sha"] for x in pages.values()}
        proof_added=_provisional(before) and not _provisional(d)
        _need(len(stale)<3 or proof_added,"Эскизы не изменились")
        if status["stage"]=="restart":
            _need(not stale,"После restart нужны три новых эскиза")
        carry=dict(previous=status["id"],keep=status["keep"],requested=status["change"],change=args.change)
    _need(number<1000,"Создай новый каталог исследования")
    out=root/("b%03d"%number)
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        stage=Path(tmp)/"stage"
        packet=stage/"critic"
        packet.mkdir(parents=True)
        _save(stage/"direction.json",d)
        _save(stage/"sketches.json",{k:v["sha"] for k,v in pages.items()})
        order=list(range(3))
        if _six(d):
            secrets.SystemRandom().shuffle(order)
            _save(stage/"order.json",dict(zip("ABC",order)))
        routes=[d["routes"][i] for i in order]
        blind={k:dict(pages["ABC"[i]]) for k,i in zip("ABC",order)}
        if _six(d):
            for k,route in zip("ABC",routes):
                blind[k]["steps"]=route.get("steps",d["steps"])
        config=dict(board=True,concept=_concept(d),solo=_bench(d),pages=blind,output=str(packet.resolve()),sizes=d["sizes"],sample=d["sample"])
        proc=subprocess.run(["node","-"],input=("const request="+json.dumps(config)+";\n"+data["studio_capture"]).encode(),
                            capture_output=True)
        _need(proc.returncode==0,proc.stderr.decode("utf-8","replace")[:1300])
        _need(pages==_sketches(root,d),"Эскизы изменились во время съёмки")
        report=_read(packet/"report.json")
        if prev and status["stage"]=="restart":
            old_imgs={s["imageHash"] for s in _read(prev/"critic/report.json")["states"]}
            _need(not any(s["imageHash"] in old_imgs for s in report["states"]),
                  "После restart остались прежние кадры")
        brief={k:d[k] for k in ("brief","audience","goal","sample","sizes","material","emotion")}
        brief["intent"]={k:{field:r[field] for field in ("typeSample","colorSource","artRole")}
                         for k,r in zip("ABC",routes)}
        if _bench(d):
            brief.update(sources=d["sources"],fontTrials=d["fontTrials"])
            for k,route in zip("ABC",routes):
                brief["intent"][k].update({name:route[name] for name in ("hierarchy","family","paletteRole","medium")})
        if _concept(d):
            for k,route in zip("ABC",routes):
                brief["intent"][k].update(idea=route["idea"],substitute=route["substitute"])
        if _concept(d):
            brief["standard"]="6.0" if _six(d) else "5.5"
        if _six(d):
            brief.update(flow=d["flow"],preliminary=_provisional(d))
            for k,route in zip("ABC",routes):
                brief["intent"][k]["method"]=route["method"]
        if carry:
            brief["iteration"]=carry
        _save(packet/"brief.json",brief)
        files={p.relative_to(stage).as_posix():_hash(p) for p in stage.rglob("*") if p.is_file()}
        ticket=_ticket(out.name,files)
        _save(stage/"record.json",dict(id=ticket,files=files))
        _save(packet/"feedback.json",dict(id=ticket,kind="independent",reviewer="",verdict="",choice="",
             evidence=[],findings={k:dict(type="",color="",art="",ux="") for k in "ABC"},
             common="",reason="",keep="",change="",**({"alternative":""} if _six(d) else {})))
        if _bench(d):
            concept=dict(identity="",loss="",argument="",viewports={size:dict(first="",second="",risk="") for size in d["sizes"]}) if _concept(d) else {}
            if _concept(d):
                if _six(d):
                    concept.update(scenarioEvidence=[],firstAction="",hierarchyProof="")
                concept["interaction"]=dict(level="",reference="",action="",response="",returnPath="",motion="",weakness="")
            _save(packet/"benchmark.json",dict(id=ticket,kind="independent",reviewer="",
                candidates={k:dict(evidence=[],comparisons=[dict(work=r["work"],difference="") for r in d["sources"]],
                    composition="",type="",color="",art="",ux="",decision="",reason="",**concept) for k in "ABC"}))
        stage.rename(out)
    return dict(id=ticket,folder=str(out/"critic"),next="benchmark" if _bench(d) else "judge",
                preliminary=_provisional(d),patterns=[] if _bench(d) else report["patterns"],errors=report["errors"])


def _benchmark(root,form,save=True):
    folder=_current_board(root)
    record=_board_record(folder)
    d=_read(folder/"direction.json")
    _need(_bench(d) and form.get("id")==record["id"],"Нужна форма этой доски формата /4–6")
    _fields(form,"reviewer kind")
    _need(form["kind"] in ("independent","self"),"Проверь вид ревью")
    _need(form["kind"]=="self" or _identity(form["reviewer"])!=_identity(d["author"]),"Отметь самопроверку")
    states=_read(folder/"critic/report.json")["states"]
    strict=_read(folder/"critic/brief.json").get("standard") in ("5.5","6.0")
    items=form.get("candidates")
    _need(isinstance(items,dict) and set(items)==set("ABC"),"Проверь каждый эскиз")
    for k,item in items.items():
        _fields(item,"composition type color art ux decision reason")
        _need(item["decision"] in ("pass","revise","reject"),"Выбери pass, revise или reject")
        if _concept(d):
            _check_concept(item,item["decision"])
            if strict and item["decision"]=="pass":
                if _six(d):
                    _fields(item,"firstAction hierarchyProof")
                    runs=[s["flow"] for s in states if s["letter"]==k]
                    _need(not any(v["errors"] for v in runs),"Есть ошибки сценария эскиза "+k)
                    frames=[f["image"] for v in runs for f in v["frames"]]
                    evidence=item.get("scenarioEvidence")
                    _need(isinstance(evidence,list) and all(isinstance(v,str) for v in evidence)
                          and sorted(evidence)==sorted(frames),"Сверь кадры сценария "+k)
                interaction=item.get("interaction")
                _fields(interaction,"level reference action response returnPath motion weakness")
                _need(interaction["reference"] in [r["work"] for r in d["sources"]],"Выбери работу для сверки уровня")
                _need(interaction["level"]=="ready" and interaction["motion"] in ("instant","sequence"),
                      "Для допуска нужны уровень показа и сценарий отклика")
                _need(len({_identity(interaction[x]) for x in ("action","response","returnPath")})==3,
                      "Раздели действие, эффект и возврат")
            views=item.get("viewports")
            _need(isinstance(views,dict) and set(views)==set(d["sizes"]),"Сверь иерархию во всех размерах")
            for v in views.values():
                _fields(v,"first second risk")
                _need(_identity(v["first"])!=_identity(v["second"]),"Различи первый и второй планы")
        shots=item.get("evidence")
        _need(isinstance(shots,list) and all(isinstance(v,str) for v in shots)
              and sorted(shots)==sorted(s["image"] for s in states if s["letter"]==k),"Сверь кадры "+k)
        checks=item.get("comparisons")
        _need(isinstance(checks,list),"Нужны сопоставления")
        for c in checks:
            _fields(c,"work difference")
        _need(sorted(c["work"] for c in checks)==sorted(r["work"] for r in d["sources"]),
              "Сопоставь "+k+" с каждым источником")
    _need(form["kind"]=="independent" or not any(x["decision"]=="pass" for x in items.values()),
              "Самопроверка допускает revise или reject. Для pass нужен независимый рецензент")
    if save:
        _save(folder/"assessment.json",form)
    return dict(id=record["id"],stage="judge",eligible=[k for k in "ABC" if items[k]["decision"]=="pass"],
                restart=all(x["decision"]=="reject" for x in items.values()))


def _judge(root,feedback,save=True):
    folder=_current_board(root)
    record=_board_record(folder)
    _need(record["id"]==feedback.get("id"),"Отзыв от другой доски")
    _fields(feedback,"reviewer kind verdict common reason keep")
    kind=feedback["kind"]
    _need(kind in ("independent","self"),"Укажи independent или self")
    if kind=="independent":
        _need(_identity(feedback["reviewer"])!=_identity(_read(folder/"direction.json")["author"]),
              "Автор не может быть независимым критиком")
    report=_read(folder/"critic/report.json")
    evidence=feedback.get("evidence")
    _need(isinstance(evidence,list) and all(isinstance(s,str) for s in evidence)
          and sorted(evidence)==sorted(s["image"] for s in report["states"]),
          "Сверь все кадры доски")
    findings=feedback.get("findings")
    _need(isinstance(findings,dict) and set(findings)==set("ABC"),"Нужны выводы по трём эскизам")
    for item in findings.values():
        _fields(item,"type color art ux")
    verdict=feedback["verdict"]
    _need(verdict in ("select","revise","restart"),"Выбери select, revise или restart")
    choice=feedback.get("choice","")
    if _bench(_read(folder/"direction.json")):
        path=folder/"assessment.json"
        _need(path.is_file(),"Сначала сравни каждый вариант с эталонами через studio benchmark")
        form=_read(path)
        outcome=_benchmark(root,form,False)
        _need(kind==form["kind"] and _identity(feedback["reviewer"])==_identity(form["reviewer"]),
              "Оценки и выбор должен подписать один рецензент")
        _need(not outcome["restart"] or verdict=="restart","Все три отклонены, нужен restart")
        if verdict=="select":
            direction=_read(folder/"direction.json")
            if _six(direction):
                _need(not _provisional(direction),"Только предварительная доска. Нужен проверенный аналог операции")
                if len(outcome["eligible"])==1:
                    _fields(feedback,"alternative")
                    _need(_identity(feedback["alternative"])!=_identity(feedback["reason"]),"Сравни с ближайшей альтернативой")
            _need(kind=="independent" and choice in outcome["eligible"],"Нужен независимый допуск pass")
        if save:
            feedback["assessment"]=_hash(path)
        else:
            _need(feedback.get("assessment")==_hash(path),"Изменена оценка до отбора")
    if verdict=="select":
        _need(choice in ("A","B","C"),"Укажи выбранный эскиз")
        _need(not report["errors"],"Устрани ошибки съёмки")
    else:
        _need(choice=="","При возврате на доработку оставь choice пустым")
        _fields(feedback,"change")
    if save:
        _save(folder/"decision.json",feedback)
    result=dict(id=record["id"],stage=verdict,choice=choice,kind=kind,keep=feedback["keep"],
                change=feedback.get("change",""),designerApproval=None)
    if verdict=="select" and _six(_read(folder/"direction.json")):
        result["selectedFile"]=_read(folder/"direction.json")["routes"][_read(folder/"order.json")[choice]]["html"]
    return result


def _board_status(root):
    folder=_current_board(root)
    r=_board_record(folder)
    if not (folder/"decision.json").exists():
        if _bench(_read(folder/"direction.json")):
            if not (folder/"assessment.json").is_file():
                return dict(id=r["id"],stage="benchmark")
            return _benchmark(root,_read(folder/"assessment.json"),False)
        return dict(id=r["id"],stage="judge")
    return _judge(root,_read(folder/"decision.json"),False)


def _approved(root,d):
    board=_current_board(root)
    status=_board_status(root)
    _need(status["stage"]=="select","Сначала заверши отбор направления. Для форматов /4–6 нужен независимый допуск")
    _need(d==_read(board/"direction.json") and
          {k:v["sha"] for k,v in _sketches(root,d).items()}==_read(board/"sketches.json"),
          "После оценки изменились эскизы или задание. Сохрани одобренные исходники отдельно")
    index=_read(board/"order.json")[status["choice"]] if _six(d) else "ABC".index(status["choice"])
    selected=d["routes"][index]
    if _six(d):
        d=dict(d,steps=selected.get("steps",d["steps"]))
    if _read(board/"critic/brief.json").get("standard") in ("5.5","6.0"):
        d=dict(d,interaction=_read(board/"assessment.json")["candidates"][status["choice"]]["interaction"])
    return dict(d,selected=selected["name"],board=status["id"],decision=_hash(board/"decision.json"),
                keep=status["keep"],reason=_read(board/"decision.json")["reason"])



def studio_cli(argv, data):
    parser=argparse.ArgumentParser(prog="desrid_design.py studio",description="Выбор направления и проверка результата")
    sub=parser.add_subparsers(dest="action",required=True)
    p=sub.add_parser("preflight",help="Проверить конечный HTML без смены статуса")
    p.add_argument("html",type=Path)
    p.add_argument("--config",type=Path)
    p.add_argument("--sizes",nargs="+",default=["390x844","1440x900"])
    p.add_argument("--out",required=True,type=Path)
    p=sub.add_parser("replay",help="Проверить действия и состояния в отдельном HTML")
    p.add_argument("html",type=Path)
    p.add_argument("scenario",type=Path)
    p.add_argument("--out",required=True,type=Path)
    p.add_argument("--sizes",nargs="+",default=["1280x720","1440x900","1920x1080"])
    p=sub.add_parser("references")
    p.add_argument("--profile",choices=data["profiles"])
    p=sub.add_parser("taste")
    p.add_argument("input",type=Path)
    p.add_argument("--save",type=Path)
    for name in ("benchmark","init","check","render","review","status","board","judge"):
        p=sub.add_parser(name)
        p.add_argument("folder",type=Path)
        if name=="init":
            p.add_argument("--profile",choices=data["profiles"],required=True)
            p.add_argument("--brief",required=True)
            p.add_argument("--mode",choices=("fresh","system"),default="fresh")
        if name in ("status","review"):
            p.add_argument("--html",type=Path,help="Сверить текущий файл с проверенной сборкой")
        if name=="render":
            p.add_argument("--config",type=Path)
            p.add_argument("html",type=Path)
            p.add_argument("--change",default="")
            p.add_argument("--repeat",action="store_true")
        if name=="board":
            p.add_argument("--change",default="")
        if name in ("review","judge","benchmark"):
            p.add_argument("feedback",type=Path)
    p=sub.add_parser("compare")
    p.add_argument("rounds",type=Path,nargs="+")
    p=sub.add_parser("learn")
    p.add_argument("file",type=Path)
    p.add_argument("input",type=Path)
    p.add_argument("--review",type=Path)
    p.add_argument("--after",type=Path,help="Второй review.json для парного бюллетеня, только мотивированные ответы")
    p.add_argument("--preview",action="store_true",help="Проверить слияние без изменения памяти")
    p.add_argument("--context",type=Path)
    args=parser.parse_args(argv)
    if args.action=="replay":
        result=_replay(args,data)
        print(json.dumps(result,ensure_ascii=False,indent=2))
        if not result["passed"]:
            raise SystemExit(2)
        return
    if args.action=="preflight":
        result=_preflight(args,data)
        print(json.dumps(result,ensure_ascii=False,indent=2))
        if result["blockers"]:
            raise SystemExit(2)
        return
    if args.action=="references":
        result=[r for r in data["benchmarks"] if not args.profile or args.profile in r["profiles"]]
    elif args.action=="taste":
        rows=studio_taste(_read(args.input),data)
        result=dict(count=len(rows),items=rows)
        if args.save:
            args.save.parent.mkdir(exist_ok=True,parents=True)
            _save(args.save,dict(schema="desrid-taste/1",items=rows))
    elif args.action=="benchmark":
        result=_benchmark(args.folder,_read(args.feedback))
    elif args.action=="learn":
        result=_learn(args,data)
    elif args.action=="compare":
        _need(len({p.resolve() for p in args.rounds})>=2,"Нужны разные раунды")
        result=_compare(args.rounds)
    elif args.action=="init":
        result=_init(args)
    elif args.action=="judge":
        result=_judge(args.folder,_read(args.feedback))
    elif args.action=="board":
        d=_read(args.folder/"direction.json")
        _direction(d,data)
        result=_board(args,d,data)
    elif args.action=="status" and _current_board(args.folder) and not _latest(args.folder):
        result=_board_status(args.folder)
    elif args.action in ("review","status"):
        path=_latest(args.folder)
        _need(path,"Сначала сделай снимки")
        feedback=_read(args.feedback) if args.action=="review" else None
        if feedback is not None and feedback.get("verdict")=="accept" and "acceptance" in _read(path/"critic/report.json"):
            _need(args.html,"Для accept сверь итоговый файл через --html")
        if args.html:
            _need(_hash(args.html)==_read(path/"critic/brief.json").get("delivery",_validate_run(path)["source"]),
                  "Файл отличается от проверенной сборки. Нужен новый показ")
        result=_status(path) if feedback is None else _review(path,feedback)
        if args.html:
            result["sameDelivery"]=True
    else:
        d=_read(args.folder/"direction.json")
        analysis=_direction(d,data)
        result=_render(args,d,data) if args.action=="render" else dict(valid=True,selected=d.get("selected"),analysis=analysis,preliminary=_provisional(d))
    print(json.dumps(result,ensure_ascii=False,indent=2))
