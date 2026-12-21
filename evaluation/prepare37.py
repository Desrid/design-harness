"""Freeze input packets separately from ratings for a 24-case blind review."""
from pathlib import Path
import json, hashlib, random, secrets, itertools
from collections import Counter

BASE = Path(__file__).resolve().parent
ROUND = BASE/'private'/'3.7'
ARMS = ('control','cards35','cards36')

def load(p):
    return json.loads(p.read_text(encoding='utf-8-sig'))

def dump(data):
    return json.dumps(data,ensure_ascii=False,indent=2)

def freeze(p, text):
    data = text.encode('utf-8')
    if p.exists():
        if p.read_bytes()!=data:
            raise ValueError(f'Existing round differs: {p.name}')
    else:
        p.write_bytes(data)
    return hashlib.sha256(data).hexdigest()

def prepare():
    cases = load(BASE/'private/3.6/cases.json')['cases']
    if len(cases)!=24 or len({c['id'] for c in cases})!=24 or any(len(c['criteria'])!=2 for c in cases):
        raise ValueError('Expected 24 unique cases and two checks per case')
    cat = load(ROUND/'snapshot-36/src/catalog.json')
    if cat['version']!='3.6' or len(cat['atoms'])!=49:
        raise ValueError('Expected frozen 3.6 catalog')
    extra = {'requirements','change-impact','acceptance','service-contract'}
    old = {k:v for k,v in cat['atoms'].items() if k not in extra}
    if len(old)!=45:
        raise ValueError('Unexpected base card set')
    form = lambda n: f'{n:02}'
    tasks = {form(i):dict(task=c['prompt'],brief=c['files']['brief.md']) for i,c in enumerate(cases,1)}
    keypath = ROUND/'key.json'
    if keypath.exists():
        secret = load(keypath)
    else:
        rng = secrets.SystemRandom()
        names = [secrets.token_hex(4) for a in ARMS]
        orders = list(itertools.permutations(ARMS))*4
        rng.shuffle(orders)
        secret = dict(files=dict(zip(ARMS,names)),order=dict(zip(tasks,orders)))
    hashes = {}
    for arm in ARMS:
        packet = {'tasks':tasks}
        if arm!='control':
            cards = old if arm=='cards35' else cat['atoms']
            packet['guide'] = dict(workflow=cat['workflow'],policy=cat['policy'],revision=cat['revision'],
                                   cards={k:{field:v[field] for field in ('title','when','steps','principle','check')}
                                          for k,v in cards.items()})
        name = secret['files'][arm]+'.txt'
        hashes[name] = freeze(ROUND/name,dump(packet))
    hashes['suite'] = freeze(ROUND/'suite.json',dump(cases))
    secret['sha256'] = hashes
    freeze(keypath,dump(secret))
    for idx in range(3):
        assert Counter(o[idx] for o in secret['order'].values())=={a:8 for a in ARMS}
    print('Packets:',sorted(secret['files'].values()))
    print('Balanced positions, 24 tasks per packet. Key remains private.')

if __name__=='__main__':
    prepare()
