"""Package an anonymized 24 x 3 visual round or decode one complete ballot."""
from pathlib import Path
import hashlib, json, itertools, argparse
from collections import Counter
from round37 import load, compact, require

BASE = Path(__file__).resolve().parent
P = BASE/'private'/'3.8'
ARMS = ('control','v36','v38')
LABELS = 'ABC'
IDS = [f'{n:02}' for n in range(1,25)]
def sha(data):
    return hashlib.sha256(data).hexdigest()

def freeze(dest,raw):
    if isinstance(raw,str): raw=raw.encode('utf8')
    dest.parent.mkdir(parents=True,exist_ok=True)
    if dest.exists():
        require(dest.read_bytes()==raw,'Изменён зафиксированный файл '+str(dest))
    else:
        with dest.open('xb') as f:f.write(raw)

def inputs(p):
    for name,digest in load(p/'manifest.json').items():
        require(sha((p/name).read_bytes())==digest,'Изменены входные данные '+name)
    key=load(p/'key.json')
    tasks=load(p/'tasks.json')
    require([t['id'] for t in tasks]==IDS and set(key['order'])==set(IDS),'Нужны 24 задания')
    require(Counter(map(tuple,key['order'].values()))==Counter({a:4 for a in itertools.permutations(ARMS)}),'Нарушена балансировка')
    require(len(set(key['dirs'].values()))==3 and set(key['dirs'])==set(ARMS),'Проверь каталоги')
    for t in tasks:
        require(len(t['sizes'])==2 and all(len(s)==2 for s in t['sizes']),'Нужны два размера')
    return tasks,key

def pack(p=P):
    tasks,key=inputs(p)
    raw={}
    for t in tasks:
        i=t['id']
        t['html']={}
        for label,arm in zip(LABELS,key['order'][i]):
            path=p/key['dirs'][arm]/(i+'.html')
            body=path.read_bytes()
            html=body.decode('utf-8-sig')
            require(len(html.strip())>200 and 'data-test' in html,'Проверь HTML '+i+label)
            raw[i+label]=body
            t['html'][label]=html
        for kind in ('source','ref'):
            f=p/'fixtures'/(kind+i+'.html')
            if f.exists():
                require(all(f.read_bytes()==(p/n/f.name).read_bytes() for n in key['dirs'].values()),'Изменён эталон')
                t[kind]=f.read_text(encoding='utf-8-sig')
    rid=sha(compact(tasks).encode('utf-8'))[:16]
    for name,body in raw.items():freeze(p/'anonymous'/(name+'.html'),body)
    freeze(p/'prototypes.json',compact({name:sha(body) for name,body in raw.items()}))
    freeze(p/'judge'/'briefs.json',compact(dict(round=rid,tasks=load(p/'tasks.json'))))
    data=dict(round=rid,tasks=tasks)
    template=(BASE/'visual38.html.in').read_text(encoding='utf-8-sig')
    require(template.count('ROUND_PAYLOAD')==1,'Проверь шаблон')
    (p/'gallery.html').write_bytes(template.replace('ROUND_PAYLOAD',compact(data).replace('<','\\u003c')).encode('utf8'))
    print('Round',rid,len(raw),'files',len(set(raw.values())),'distinct')
    return rid

def score(data,key,ballot):
    votes=ballot['votes']
    require(ballot['round']==data['round'] and set(votes)==set(IDS),'Нужен полный бюллетень этой серии')
    expert=all('scores' in v for v in votes.values())
    require(expert or all('scores' not in v for v in votes.values()),'Часть оценок отсутствует')
    stats=Counter({a:0 for a in (*ARMS,'tie','reject')})
    sums={a:[0,0,0] for a in ARMS}
    details=[]
    for i in IDS:
        v=votes[i]
        pick=v['pick']
        require(pick in ('A','B','C','tie','reject') and isinstance(v.get('why',''),str),'Некорректный выбор '+i)
        order=dict(zip(LABELS,key['order'][i]))
        winner=order.get(pick,pick)
        stats[winner]+=1
        item=dict(id=i,pick=winner,why=v.get('why',''),order=order)
        if expert:
            require(set(v['scores'])==set(LABELS) and v.get('why','').strip(),'Проверь оценки '+i)
            for label,arm in order.items():
                points=v['scores'][label]
                require(isinstance(points,list) and len(points)==3 and all(type(x)==int and x in (0,1) for x in points),'Проверь баллы '+i)
                item[arm]=points
                sums[arm]=[x+y for x,y in zip(sums[arm],points)]
        details.append(item)
    return dict(round=data['round'],preferences=dict(stats),criteria=sums if expert else None,details=details)

def decode(path,p=P):
    _,key=inputs(p)
    data=load(p/'judge'/'briefs.json')
    for n,h in load(p/'prototypes.json').items():
        require(sha((p/'anonymous'/(n+'.html')).read_bytes())==h,'Изменены варианты')
    return score(data,key,load(path))

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('stage',choices=['pack','score'])
    ap.add_argument('ballot',type=Path,nargs='?')
    opt=ap.parse_args()
    if opt.stage=='pack':pack()
    elif opt.ballot:
        result=decode(opt.ballot)
        out=P/('decoded-'+sha(opt.ballot.read_bytes())[:12]+'.json')
        freeze(out,json.dumps(result,ensure_ascii=False,indent=2))
        print(result['preferences'],result['criteria'],out)
    else:ap.error('Укажите файл бюллетеня')
