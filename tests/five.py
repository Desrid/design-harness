"""Replay the five original 5.4 UI examples in the assembled offline gallery."""
import argparse
import json
import subprocess
import sys
from pathlib import Path

HERE=Path(__file__).resolve().parents[1]
# Each tuple gives a representative pointer/Tab target, a layer trigger,
# and one set of vertically related elements. Restrict these to the demo.
CASES=[
    ("priliv","#next","#source","#030a16",".text h2",".text p","footer"),
    ("smena","#method","#cart","#f7f5ef",".t h2",".t p",".buy"),
    ("dok","#alarm",None,"#ffcc40","#alarm span:first-child","#alarm strong","#alarm span:last-child"),
    ("setka","#court1","#source","#123c32",".sub",".times",".foot"),
    ("posle","#put0","#movie0","#121111","#movie0 .film","#movie0 .where","#movie1 .film"),
]


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("gallery",type=Path)
    parser.add_argument("output",type=Path)
    args=parser.parse_args()
    args.output.mkdir(parents=True,exist_ok=False)
    summaries={}
    for i,(key,control,trigger,bg,a,b,c) in enumerate(CASES):
        cfg=dict(entry=[".grid >> nth="+str(i)],controls=[control],spacing=dict(background=bg,
                 groups=[dict(name=key,axis="y",inner=[a,b],outer=[b,c])]))
        if key=="dok":
            # The identification strip switches to a single horizontal line on mobile.
            cfg["spacing"]["groups"][0]["minWidth"]=851
            cfg["spacing"]["groups"].append(dict(name="strip",axis="x",maxWidth=850,
                                                 inner=[a,b],outer=[b,c]))
        if trigger:
            cfg["layers"]=dict(anchors=["header","#subject"],cases=[
                dict(name="dialog",open=trigger,layer="#modal",close="#close")])
        config=args.output/(key+".json")
        config.write_text(json.dumps(cfg,indent=2),encoding="utf8")
        proc=subprocess.run([sys.executable,"-X","utf8",str(HERE/"desrid_design.py"),"studio","preflight",
                             str(args.gallery),"--config",str(config),"--out",str(args.output/key)],
                            capture_output=True,encoding="utf8")
        if proc.returncode not in (0,2) or not (args.output/key/"report.json").is_file():
            raise RuntimeError(proc.stderr[:500])
        report=json.loads((args.output/key/"report.json").read_text(encoding="utf8"))
        failures={b["code"] for b in report["blockers"]}
        if "incomplete-run" in failures:
            raise RuntimeError(report["blockers"])
        summaries[key]=dict(source=report["source"],status=json.loads(proc.stdout)["stage"],
                            blockers=report["blockers"],views=[dict(size=r["size"],mode=r["mode"],
                            intervals=r.get("spacing"),layers=r.get("layers")) for r in report["checks"]])
        print(key,sorted(failures),flush=True)
    (args.output/"summary.json").write_text(json.dumps(summaries,indent=2,ensure_ascii=False),encoding="utf8")
    assert all(any(b["code"]=="icon-size" for b in item["blockers"]) for item in summaries.values())
    assert {"system-select","double-ring"}<={b["code"] for b in summaries["smena"]["blockers"]}
    assert any(b["code"]=="layer-shift" for b in summaries["posle"]["blockers"])


if __name__=="__main__":
    main()

