"""Make a private offline ballot from twelve locally prepared visual excerpts."""
import argparse
from base64 import b64encode
import json
from pathlib import Path


def build(plates,output):
    here=Path(__file__).resolve().parent
    shell=(here.parent/"Desrid-Type.html").read_text(encoding="utf-8")
    template=(here/"calibration.html").read_text(encoding="utf-8")
    refs=json.loads((here/"benchmarks.json").read_text(encoding="utf-8"))
    for i,ref in enumerate(refs,1):
        image=(plates/("p%d.webp"%i)).read_bytes()
        if image[:4]!=b"RIFF" or image[8:12]!=b"WEBP":
            raise ValueError("Expected a WebP excerpt for "+ref["name"])
        ref["picture"]="data:image/webp;base64,"+b64encode(image).decode("ascii")
    markers=["<!--NAV-->","<!--MORE-->","<!--MAIN-->","<!--SCRIPT-->"]
    shell=shell.replace("/*MORE*/",markers[1]).replace("Desrid · Проба шрифтов","Desrid · Калибровка вкуса")
    for i,m in enumerate(markers):
        content=template.split(m,1)[1]
        if i+1<len(markers):
            content=content.split(markers[i+1],1)[0]
        shell=shell.replace(m,content)
    with output.open("x",encoding="utf-8") as f:
        f.write(shell.replace("__REFERENCES__",json.dumps(refs,ensure_ascii=False).replace("<","\\u003c")))


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("plates",type=Path,help="p1.webp through p12.webp in benchmarks.json order")
    parser.add_argument("output",type=Path)
    args=parser.parse_args()
    build(args.plates,args.output)
