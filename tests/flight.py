"""Replay a trusted local Izgib flight with a non-visual probe on the ribbon tip."""
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEMO = ROOT / "examples" / "izgib"


def measure(source, folder):
    html = source.read_text(encoding="utf-8")
    ms = int(re.search(r"duration=(\d+)", html)[1])
    # Before the first loop the tip is the midpoint between the two outer
    # strands. From then on it is the fractional endpoint of the 3D path.
    line = "ctx.lineTo(lerp(wx,gx,enter)+ox*(1-enter*fall),lerp(wy,gy,enter)+oy*(1-enter*fall))"
    assert html.count(line) == html.count("if(feed<=0)return") == 1
    html = html.replace("if(pull<1){", "let ends=[];if(pull<1){")
    html = html.replace(line, line + "\n    if(p===inlet[samples]&&(i===0||i===n-1)) ends.push([" + line[11:-1] + "])")
    html = html.replace("if(feed<=0)return", """
 const j0=Math.floor(tip),j1=Math.min(j0+1,steps)
 for(const [key,axis,i] of [['motionX','x',0],['motionY','y',1]]){
  cv.dataset[key]=feed<=0?(ends[0][i]+ends[1][i])/2:lerp(knot[j0][axis],knot[j1][axis],tip-j0)
 }
 if(feed<=0)return""")
    (folder/"flight.html").write_text(html, encoding="utf-8")
    d = json.loads((DEMO/"direction.json").read_text(encoding="utf-8"))
    d["sources"][0]["source"] = source.name
    for step in d["steps"]:
        step["motion"].update(track="canvas", ms=ms)
    (folder/"direction.json").write_text(json.dumps(d), encoding="utf-8")
    cmd = [sys.executable, "-X", "utf8", str(ROOT/"desrid_design.py"), "studio", "render",
           str(folder), str(folder/"flight.html")]
    report = json.loads(subprocess.check_output(cmd, encoding="utf-8"))
    assert not report["technical"], report["technical"]
    assert len(report["motion"]) == 4
    for m in report["motion"]:
        t = m["trajectory"]
        assert t["samples"] == 1+(ms+15)//16 and t["maxStepPx"] > 0
        print(source.name, m["size"], m["step"], t)


if __name__ == "__main__":
    for src in list(map(Path, sys.argv[1:])) or [DEMO/"Izgib-Flight.html"]:
        with tempfile.TemporaryDirectory() as tmp:
            measure(src, Path(tmp))
