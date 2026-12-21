"""Synthetic scoring and tamper checks. No access to private rounds."""
import hashlib
import itertools
import runpy
import sys
from pathlib import Path

def verify():
    directory = Path(__file__).resolve().parents[1] / "evaluation"
    sys.path.insert(0,str(directory))
    try:
        m=runpy.run_path(str(directory/"score40.py"))
    finally:
        sys.path.pop(0)
    for count,n in ((3,3),(6,3),(12,3),(24,2)):
        ids=[f"{i:02}" for i in range(1,count+1)]
        order=dict(zip(ids,list(itertools.permutations(["alpha","bravo","charlie"]))*(count//6)))
        if count==3:
            order=dict(zip(ids,[("alpha","bravo","charlie"),("bravo","charlie","alpha"),("charlie","alpha","bravo")]))
        tasks=[dict(id=i,criteria=["test"]*n,answers=dict.fromkeys("ABC","example")) for i in ids]
        digest=hashlib.sha256(m["compact"](tasks).encode()).hexdigest()[:16]
        data=dict(round=digest,tasks=tasks)
        votes={i:dict(pick="A",scores={l:[int(l=="A")]*n for l in "ABC"},why="Reason") for i in ids}
        ballot=dict(round=digest,votes=votes)
        result=m["evaluate"](data,order,ballot)
        picks={"01":dict(pick="B", why="", scores=dict.fromkeys("ABC",[None]*n)),
               "02":dict(pick="tie"),"03":dict(pick="reject",why="  похожи "),"04":dict(pick="")}
        if count==3:del picks["04"]
        def pref(values):
            return m["evaluate"](data,order,dict(round=digest,votes=values),preferences=True)
        decoded=pref(picks)
        assert decoded["selected"]==3 and decoded["tie"]==decoded["reject"]==1
        assert decoded["preferred"]==dict(alpha=0,bravo=1,charlie=0)
        assert decoded["details"][-1]["why"]=="похожи" and "maxPoints" not in decoded
        for bad in [{"01":{"pick":""}},{"01":{"pick":"AB"}},{"00":{"pick":"A"}},{}]:
            try: pref(bad)
            except ValueError: pass
            else: raise AssertionError("Invalid preferences")
        assert all(r==dict(points=count*n//3,preferred=count//3,full=count//3) for r in result["summary"].values())
        for obj,k,bad in [(order,"01",order["02"]), (ballot,"round","other"), (votes["01"],"why"," "),
                          (votes["02"],"pick","AB"), (votes["03"]["scores"],"A",[True]*n),
                          (votes["01"]["scores"],"C",[0]),(tasks[0],"id","03"),(ballot,"votes",{})]:
            original=obj[k]
            obj[k]=bad
            try:
                m["evaluate"](data,order,ballot)
            except ValueError:
                pass
            else:
                raise AssertionError(k)
            finally:
                obj[k]=original
    print("OK: 4.0 text and visual ballots, balanced labels, binary criteria and invalidation.")
