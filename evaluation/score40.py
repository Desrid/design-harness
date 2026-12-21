"""Score a single blinded three-way ballot. No networking or model calls."""
import argparse
import hashlib
import itertools
import json
from collections import Counter
from pathlib import Path
from round37 import compact, load, require


def evaluate(review, order, ballot, *, preferences=False):
    tasks = review["tasks"]
    digest = hashlib.sha256(compact(tasks).encode()).hexdigest()[:16]
    require(digest == review["round"] == ballot["round"], "Проверь идентификатор раунда и содержимое")
    ids = {t["id"] for t in tasks}
    require(len(ids) == len(tasks) and len(ids) in (3, 6, 12, 24) and ids == set(order)
            and isinstance(ballot["votes"],dict) and set(ballot["votes"]) <= ids
            and (preferences or ids == set(ballot["votes"])), "Проверь задания и полноту раунда")
    arms = sorted(order[tasks[0]["id"]])
    require(len(set(arms)) == len(arms) == 3 and all(sorted(p)==arms for p in order.values()),
            "Неверные варианты")
    if len(ids)==3:
        require(all(sorted(column)==arms for column in zip(*order.values())), "Нарушена балансировка позиций")
    else:
        require(Counter(map(tuple, order.values())) == Counter({p: len(ids)//6 for p in itertools.permutations(arms)}),
                "Нарушена балансировка")
    n = 2 if len(ids) == 24 else 3
    if preferences:
        counts = {a:0 for a in arms}
        details = []
        labels = Counter()
        for task in tasks:
            i = task["id"]
            if i not in ballot["votes"]:
                continue
            vote = ballot["votes"][i]
            require(isinstance(vote,dict) and vote.get("pick") in ("","A","B","C","tie","reject")
                    and isinstance(vote.get("why",""),str) and set(task["answers"])==set("ABC")
                    and len(task["criteria"])==n, "Проверь выбор " + i)
            label = vote["pick"]
            if not label:
                continue
            labels[label] += 1
            if label in ("A","B","C"):
                pick = order[i]["ABC".index(label)]
                counts[pick] += 1
            else:
                pick = label
            details.append(dict(id=i, label=label, pick=pick, why=vote.get("why","").strip()))
        require(details,"В файле нет выбранных вариантов")
        return dict(round=digest, mode="preferences", selected=len(details), total=len(ids),
                    preferred=counts, tie=labels["tie"], reject=labels["reject"], details=details)
    totals = {a: dict(points=0, full=0, preferred=0) for a in arms}
    results = []
    for t in tasks:
        i = t["id"]
        v = ballot["votes"][i]
        pick = v["pick"]
        require(set(v["scores"]) == set(t["answers"]) == set("ABC") and len(t["criteria"]) == n,
                "Неверные варианты или критерии " + i)
        require(pick in ("A","B","C","tie","reject") and isinstance(v["why"],str) and v["why"].strip(),
                "Нужен выбор и обоснование " + i)
        row = dict(id=i, pick=pick, why=v["why"], scores={})
        for l, arm in zip("ABC", order[i]):
            scores = v["scores"][l]
            require(isinstance(scores,list) and len(scores)==n and
                    all(type(x) is int and x in (0,1) for x in scores), "Проверь баллы " + i)
            row["scores"][arm] = scores
            totals[arm]["points"] += sum(scores)
            totals[arm]["full"] += int(all(scores))
            if pick == l:
                row["pick"] = arm
                totals[arm]["preferred"] += 1
        results.append(row)
    return dict(round=digest, maxPoints=n*len(ids), summary=totals, details=results)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("review", type=Path)
    p.add_argument("key", type=Path)
    p.add_argument("ballot", type=Path)
    p.add_argument("--preferences", action="store_true", help="Только выбор, без подсчёта баллов")
    args = p.parse_args()
    review = load(args.review)
    kind = "text" if len(review["tasks"]) == 24 else "screen"
    print(json.dumps(evaluate(review,load(args.key)[kind],load(args.ballot),
                              preferences=args.preferences),ensure_ascii=False,indent=2))
