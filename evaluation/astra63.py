"""Prepare independent work folders and a fresh balanced blind review for Astra."""
import argparse
import hashlib
import itertools
import json
import runpy
import secrets
from pathlib import Path

from round37 import ARMS, BASE, ROUND, assemble, compact, load, markdown, render, require, score

HERE = BASE / 'private' / 'astra63'
EXTRA = {'requirements', 'change-impact', 'acceptance', 'service-contract'}


def save(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = content if isinstance(content, bytes) else content.encode('utf8')
    if path.exists():
        require(path.read_bytes() == raw, 'Input or output changed: ' + path.name)
    else:
        with path.open('xb') as f:
            f.write(raw)
    return hashlib.sha256(raw).hexdigest()


def prepare():
    _, old = assemble(ROUND)
    installer = ROUND/'snapshot-36'/'desrid_design.py'
    require(hashlib.sha256(installer.read_bytes()).hexdigest() ==
            '41c1e82e78cbbb42164bebb22c0f578e7dbe8162f98b12e4dfc47f8e1eea1185', 'Unexpected snapshot')
    runtime = runpy.run_path(str(installer))
    files = runtime['skill_files']()
    rng = secrets.SystemRandom()
    if (HERE/'key.json').exists():
        key = load(HERE/'key.json')
    else:
        names = ['pine','oak','elm']
        rng.shuffle(names)
        order = list(itertools.permutations(ARMS))*4
        rng.shuffle(order)
        key = dict(files=dict(zip(ARMS,names)), order=dict(zip(old['order'],order)),
                   visual=rng.sample(ARMS,3))
    hashes = {'suite':save(HERE/'suite.json',(ROUND/'suite.json').read_bytes())}
    checks = {}
    for arm, name in key['files'].items():
        root = HERE/name
        packet = ROUND/(old['files'][arm]+'.txt')
        hashes[name+'.txt'] = save(HERE/(name+'.txt'),packet.read_bytes())
        payload = load(packet)
        checks[name+'/tasks.json'] = save(root/'tasks.json',json.dumps(payload['tasks'],ensure_ascii=False,indent=2))
        checks[name+'/desk.md'] = save(root/'desk.md',(BASE/'briefs'/'desk.md').read_bytes())
        if arm == 'control':
            continue
        guide = payload['guide']['cards']
        require(set(guide)==set(runtime['ATOMS'])-(EXTRA if arm=='cards35' else set()),'Unexpected guide')
        for path, content in files.items():
            if arm=='cards35':
                if Path(path).stem in EXTRA:
                    continue
                if path.endswith('SKILL.md'):
                    content = '\n'.join(line for line in content.split('\n') if
                        not any('/'+k+'.md' in line for k in EXTRA) and line!='## От постановки до приёмки')
            rel = name+'/.agents/skills/'+path
            checks[rel] = save(HERE/rel,content.rstrip('\n')+'\n')
    require(len({checks[n+'/tasks.json'] for n in key['files'].values()})==1,'Mismatched briefs')
    save(HERE/'key.json',compact(dict(key,sha256=hashes)))
    save(HERE/'inputs.json',compact(checks))
    print('Ready: three equal briefs, 24 items each. New shuffled labels.')


def collect():
    for path,sha in load(HERE/'inputs.json').items():
        require(hashlib.sha256((HERE/path).read_bytes()).hexdigest()==sha,'Changed input: '+path)
    for n in load(HERE/'key.json')['files'].values():
        obj=load(HERE/n/'answers.json')
        require(len(obj)==24 and all(isinstance(s,str) and s.strip() for s in obj.values()),'Invalid answers')
        save(HERE/(n+'.json'),compact(obj))
    data,key=assemble(HERE)
    save(HERE/'review.json',compact(data))
    save(HERE/'review.html',render(data))
    print(data['round'],len(data['tasks']),'tasks')
    return data,key


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('stage',choices=['prepare','collect','score','visual'])
    args=parser.parse_args()
    if args.stage=='prepare':
        prepare()
    elif args.stage=='visual':
        key=load(HERE/'key.json')
        screens=[]
        for label,arm in zip('ABC',key['visual']):
            source=HERE/key['files'][arm]/'desk.html'
            save(HERE/'screens'/(label+'.html'),source.read_bytes())
            screens.append(source.read_text(encoding='utf-8-sig'))
        template=(BASE/'astra63.html.in').read_text(encoding='utf8')
        save(HERE/'interfaces.html',template.replace('SCREENS_DATA',compact(screens).replace('<','\\u003c')))
    else:
        data,key=collect()
        if args.stage=='score':
            report=score(data,key,load(HERE/'ballot.json'))
            save(HERE/'results.json',json.dumps(report,ensure_ascii=False,indent=2))
            save(HERE/'details.md',markdown(data,report).replace('серия 3.7','Astra 6.3 · серия 3.7'))
            print(report['summary'])
