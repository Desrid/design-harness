"""Build a self-contained, key-free view of two blinded reviews."""
import argparse
import hashlib
from pathlib import Path
from round37 import compact, load, require

def render(base,screen_only=False):
    data = {"html":{}}
    for kind in (("screen",) if screen_only else ("text","screen")):
        path = base/(kind+"judge")
        review = load(path/"review.json")
        digest = hashlib.sha256(compact(review["tasks"]).encode()).hexdigest()[:16]
        require(digest==review["round"], "Изменились задания или ответы")
        data[kind] = review
        if kind=="screen":
            for task in review["tasks"]:
                i=task["id"]
                require(i in {f"{j:02}" for j in range(1,13)}, "Неверный номер задания")
                for l in "ABC":
                    raw=(path/(i+l+".html")).read_bytes()
                    require(hashlib.sha256(raw).hexdigest()==task["answers"][l],"Изменился прототип "+i+l)
                    data["html"][i+l]=raw.decode("utf-8-sig")
    template=Path(__file__).with_suffix(".html.in").read_text(encoding="utf-8")
    template=template.replace('EMBED_ADAPTER',Path(__file__).with_name('embed.cjs').read_text(encoding='utf-8'))
    if screen_only:
        fallback=load(base/"fallback.json")
        require(fallback["round"]==data["screen"]["round"],"Снимки от другого раунда")
        keys={f"{t['id']}{l}-{w}-{step}" for t in data["screen"]["tasks"]
              for w,h in t["sizes"] for l in "ABC" for step in range(3)}
        require(set(fallback["frames"])==keys and all(s.startswith("data:image/webp;base64,")
                for s in fallback["frames"].values()),"Проверь комплект снимков")
        data["frames"]=fallback["frames"]
        version = '4.3.0' if len(data["screen"]["tasks"]) == 12 else '4.2.1'
        template=template.replace('4.0.2',version).replace("choices($('#modes'),[['screen','Интерфейсы'],['text','Рекомендации']],mode,switchMode)","$('#modes').textContent='Слепое сравнение'")
    return template.replace("REVIEW_PAYLOAD",compact(data).replace("<","\\u003c"))

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base",type=Path)
    parser.add_argument("output",type=Path)
    parser.add_argument("--screen-only",action="store_true")
    args=parser.parse_args()
    args.output.write_bytes(render(args.base,args.screen_only).encode("utf-8"))
