"""Use artificial labels only. No evaluation answers or model calls."""
import hashlib
import itertools
import json
import runpy
import tempfile
from pathlib import Path

root=Path(__file__).resolve().parents[1]
module=runpy.run_path(str(root/'evaluation'/'round37.py'))

def verify():
    with tempfile.TemporaryDirectory() as work:
        base=Path(work)
        ids=[f'{i:02}' for i in range(1,25)]
        arms=module['ARMS']
        key=dict(files=dict(zip(arms,['xx','yy','zz'])),sha256={},
                 order=dict(zip(ids,list(itertools.permutations(arms))*4)))

        def put(name,obj):
            data=json.dumps(obj,ensure_ascii=False).encode()
            (base/name).write_bytes(data)
            return hashlib.sha256(data).hexdigest()

        def rejects(fn,*args):
            try: fn(*args)
            except ValueError: return
            raise AssertionError('Expected validation failure')

        for n in key['files'].values():
            key['sha256'][n+'.txt']=put(n+'.txt',{'private':'secret marker'})
            put(n+'.json',{i:'Пример '+i+' '+str(j) for j,i in enumerate(ids)})
        key['sha256']['suite']=put('suite.json',[dict(prompt='Проверка',files={'brief.md':'</script><img>'},
            criteria=[{'description':'Первый'},{'description':'Второй'}]) for i in ids])
        put('key.json',key)
        data,secret=module['assemble'](base)
        view=module['render'](data)
        assert not any(x in view for x in ['secret marker','cards35','cards36','</script><img>'])
        ballot=dict(round=data['round'],votes={i:dict(pick='A',why='Причина',scores={'A':[1,1],'B':[1,0],'C':[0,0]}) for i in ids})
        report=module['score'](data,secret,ballot)
        md=module['markdown'](data,report)
        assert md.count('| 24 | 8 | 8 |')==3 and '| 3.6 и 3.5¹ | 12 | 0 | 12 |' in md
        assert all(x==dict(preferred=8,points=24,full=8) for x in report['summary'].values())
        ballot['votes']['01']['scores']['A'][0]=True
        rejects(module['score'],data,secret,ballot)
        del ballot['votes']['01']
        rejects(module['score'],data,secret,ballot)
        put('xx.json',{})
        rejects(module['assemble'],base)
        put('xx.txt',{'modified':True})
        rejects(module['assemble'],base)
        print('OK: 24 synthetic ballots, balanced positions, private key, invalidation and escaping.')

if __name__=='__main__':
    verify()
