"""Synthetic fixtures only. No private 3.8 data or browser needed."""
from pathlib import Path
import tempfile
import itertools
import json
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'evaluation'))
import visual38 as v

def verify():
    def invalid(fn,*args):
        try:fn(*args)
        except ValueError:return
        raise AssertionError('Accepted malformed round')
    with tempfile.TemporaryDirectory() as name:
        p=Path(name)
        key=dict(dirs=dict(zip(v.ARMS,['one','two','three'])),order=dict(zip(v.IDS,list(itertools.permutations(v.ARMS))*4)))
        tasks=[dict(id=i,brief='Испытание',category='Тип',title=i,expect='OK',sizes=[[1280,600],[360,740]]) for i in v.IDS]
        for n,val in [('key.json',key),('tasks.json',tasks)]:
            v.freeze(p/n,v.compact(val))
        v.freeze(p/'manifest.json',v.compact({n:v.sha((p/n).read_bytes()) for n in ('tasks.json','key.json')}))
        for i in v.IDS:
            for j,folder in enumerate(key['dirs'].values()):
                v.freeze(p/folder/(i+'.html'),'<html><button data-test="act">OK</button><script></script></html>'+i+str(j)*202)
        rid=v.pack(p)
        page=(p/'gallery.html').read_text(encoding='utf8')
        assert page.count('</script>')==1 and all(k not in page for k in ('v36','v38','key.json','manifest.json'))
        ballot=dict(round=rid,votes={i:dict(pick='A',why='Тест',scores=dict(A=[1,1,1],B=[1,1,0],C=[0,0,0])) for i in v.IDS})
        data=dict(round=rid)
        result=v.score(data,key,ballot)
        for arm in v.ARMS:
            assert result['preferences'][arm]==8 and result['criteria'][arm]==[16,16,8]
        ballot['votes']['01']['scores']['A'][0]=True
        invalid(v.score,data,key,ballot)
        ballot['votes']={i:dict(pick='tie') for i in v.IDS}
        assert v.score(data,key,ballot)['preferences']['tie']==24
        invalid(v.score,dict(round='bad'),key,ballot)
        del ballot['votes']['06']
        invalid(v.score,data,key,ballot)
        (p/'one'/'02.html').write_text('drift',encoding='utf8')
        invalid(v.pack,p)
        print('OK: 72 synthetic files, anonymous render, scoring, partial ballots and drift.')
if __name__=='__main__':verify()

