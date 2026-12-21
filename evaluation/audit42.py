"""Compare trusted local harness snapshots on the same twelve inputs."""
import argparse
import hashlib
import json
import runpy
import sys
import io
from contextlib import redirect_stdout
from pathlib import Path

def cli(mod, args):
    old=sys.argv
    out=io.StringIO()
    try:
        sys.argv=["desrid_design.py"]+args
        with redirect_stdout(out):
            mod["main"]()
    finally:
        sys.argv=old
    return out.getvalue().strip()

def measure(path):
    mod=runpy.run_path(str(path))
    briefs=json.loads(Path(__file__).with_name("briefs42.json").read_text(encoding="utf-8"))
    data=mod["DATA"]
    files=mod["skill_files"]()
    mains=[v for k,v in files.items() if k.endswith("/SKILL.md")]
    assert len(briefs)==len({p for p,_ in briefs})==len(mod["PROFILES"])
    rows={}
    for profile, brief in briefs:
        args=["start",brief,"--mode","new","--profile",profile]
        first=cli(mod,args)
        first_json=json.loads(cli(mod,args+["--json"]))
        full=mod["plan"](profile,"new",[],True)
        rows[profile]=dict(start=len(first),cards=len(first_json["cards"]),plan=len(full),
            foundationChecks=sum(mod["ATOMS"][key]["check"] in first for key in ["copy","type","scale","spacing"]),
            placeholders=first.count("уточнить по материалам"),hypotheses=first.count("· гипотеза"))
        if "--checks" in first:
            late=cli(mod,args+["--checks"])
            assert data["policy"] in full and all(mod["ATOMS"][k]["check"] in full for k in ("copy","type","scale","spacing"))
            assert "Полный маршрут" in late and brief not in late
            rows[profile]["review"]=len(late)
    return dict(version=data["version"],sha256=hashlib.sha256(path.read_bytes()).hexdigest(),
                policy=hashlib.sha256(data["policy"].encode()).hexdigest(),
                policyCopies=sum(v.count(data["policy"]) for v in mains),
                entry=len(files["desrid-design/SKILL.md"]),masters=sum(map(len,mains)),
                start=sum(r["start"] for r in rows.values()),profiles=rows)

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scripts",nargs="+",type=Path)
    args=parser.parse_args()
    print(json.dumps([measure(p) for p in args.scripts],ensure_ascii=False,indent=2))
