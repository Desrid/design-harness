"""Exercise the portable CLI with disposable, synthetic project files."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile


def verify():
    root = Path(__file__).resolve().parents[1]
    with tempfile.TemporaryDirectory() as work:
        base = Path(work)
        cli = base / 'design.py'
        cli.write_bytes((root/'desrid_design.py').read_bytes())

        def run(*args,code=0):
            res = subprocess.run([sys.executable,str(cli),'handoff',*map(str,args)],
                                 env={**os.environ,'PYTHONUTF8':'1'},encoding='utf8',
                                 capture_output=True,cwd=base)
            assert res.returncode==code and 'Traceback' not in res.stderr,(args,res.stdout,res.stderr)
            return res.stderr if code==2 else res.stdout if args[0]=='report' else json.loads(res.stdout)

        def save(obj,path='draft.json'):
            (base/path).write_text(json.dumps(obj,ensure_ascii=False),encoding='utf8')

        change=base/'openspec/changes/booking'
        spec=change/'specs/web/reserve/spec.md'
        spec.parent.mkdir(parents=True)
        content='''## ADDED Requirements
### Requirement 1: Показать ошибку
Система MUST сохранить ввод
#### Scenario 1: Нет мест
WHEN запись недоступна
THEN видна ошибка
```md
#### Scenario: Example
```
### Requirement: Только desktop
'''
        spec.write_text(content,encoding='utf8')
        archive=change.parent/'archive/old/specs/reserve/spec.md'
        archive.parent.mkdir(parents=True)
        archive.write_text(content,encoding='utf8')
        stories=base/'storybook-static/index.json'
        stories.parent.mkdir()
        index={'entries':{'form--invalid':dict(id='form--invalid',type='story',title='Form',name='Ошибка'),
                          'doc':dict(type='docs',name='Документация')}}
        save(index,stories)
        found=run('discover','.')
        assert found['changes']==['openspec/changes/booking']
        assert run('discover','openspec')['changes']==['changes/booking']
        assert run('discover','openspec/changes')['changes']==['booking']
        assert len(run('inspect','--change',change)['spec']['scenarios'])==1
        assert found['storyIndexes']==['storybook-static/index.json']
        (base/'test.html').write_text('<form></form>')
        draft=run('init-html','reserve','test.html','--width',1280,'--height',720)
        draft.update(goal='Запись',keep='Ввод',scope='Форма',implementation='build-1')
        draft['target'].update(route='/reserve',module='Booking',designSystem='UI 1',dataContract='POST /booking')
        draft['states'][0].update(trigger='Записаться',expected='Нет мест',focus='Ошибка',fixture='full',test='conflict')
        draft['tokens'][0].update(role='Цвет',design='red',code='--error')
        draft['components'][0].update(name='Поле',entry='ui/Form',variant='error',basis='Storybook')
        save(draft)
        inputs=['--change',change,'--stories',stories]
        run('trace','draft.json','--change',archive.parents[2],code=2)
        run('trace','draft.json','--change',change.parent,code=2)
        run('trace','draft.json',code=2)
        linked=run('trace','draft.json',*inputs)
        trace=linked['trace']
        assert list(trace['stories'])==['form--invalid']
        assert list(trace['links'])==['specs/web/reserve/spec.md:4']
        assert len(trace['decisions'])==1
        save(linked)
        run('check','draft.json',code=2)
        assert len(run('check','draft.json',*inputs,code=1)['open'])==3
        row=next(iter(trace['links'].values()))
        row.update(owner='QA',checks=['bad'])
        save(linked)
        run('check','draft.json',*inputs,code=2)
        row['checks']=['default@main']
        next(iter(trace['decisions'].values())).update(owner='Аналитик',resolution='Только desktop',basis='Бриф')
        linked['components'][0]['story']='doc'
        save(linked)
        assert 'doc' in run('check','draft.json',*inputs,code=1)['open'][0]
        linked['components'][0]['story']='form--invalid'
        save(linked)
        assert run('check','draft.json',*inputs)['scenarios']==1
        assert run('check','draft.json','--qa',*inputs,code=1)['missing']
        (base/'proof.txt').write_text('Conflict test')
        record=['record','draft.json','default@main','proof.txt','--observed','Нет мест','--result','passed']
        linked=run(*record,*inputs)
        save(linked)
        assert run('check','draft.json','--qa',*inputs)['status']=='complete'
        report=run('report','draft.json',*inputs)
        assert 'form--invalid' in report and 'Только desktop' in report and 'default@main' in report
        index['entries']['form--invalid']['name']='Changed'
        save(index,stories)
        assert 'form--invalid' in run('check','draft.json','--qa',*inputs,code=1)['open'][0]
        run(*record,*inputs,code=2)
        index['entries']['form--invalid']['name']='Ошибка'
        save(index,stories)
        spec.write_text(content.replace('видна ошибка','показаны даты'),encoding='utf8')
        assert 'Изменились' in run('check','draft.json','--qa',*inputs,code=1)['open'][0]
        updated=run('trace','draft.json',*inputs)
        assert not next(iter(updated['trace']['links'].values()))['checks']
        save(updated)
        assert run('check','draft.json','--qa',*inputs,code=1)['missing']
        save({'stories':{'faq':{'name':'FAQ','kind':'Help'}}},stories)
        save(draft)
        assert 'faq' in run('trace','draft.json','--stories',stories)['trace']['stories']
        print('OK: OpenSpec, Storybook, mapping, evidence, drift and recovery.')


if __name__=='__main__':
    verify()
