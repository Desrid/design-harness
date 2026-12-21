"""Portable handoff workflow and negative coverage tests. No browser required."""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def verify():
    with tempfile.TemporaryDirectory() as work:
        base = Path(work)
        isolated = base / 'design.py'
        isolated.write_bytes((ROOT/'desrid_design.py').read_bytes())

        def cli(*args, code=0):
            proc = subprocess.run([sys.executable,str(isolated),'handoff',*map(str,args)],
                                  cwd=base, capture_output=True, encoding='utf8',
                                  env={**os.environ,'PYTHONUTF8':'1'})
            assert proc.returncode==code,(args, proc.stdout[:400],proc.stderr)
            assert 'Traceback' not in proc.stderr, proc.stderr
            if code==2 or args[0]=='report':
                return proc.stderr or proc.stdout
            return json.loads(proc.stdout)

        def save(obj,name='plan.json'):
            (base/name).write_text(json.dumps(obj,ensure_ascii=False),encoding='utf8')

        url='https://www.figma.com/design/Abc123/Example?node-id=1-2'
        def start(brief,*args,ok=True):
            run = subprocess.run([sys.executable,str(isolated),'start',brief,*args,'--json'],
                                 cwd=base,capture_output=True,encoding='utf8',env={**os.environ,'PYTHONUTF8':'1'})
            assert (run.returncode==0)==ok and 'Traceback' not in run.stderr,run.stderr
            return json.loads(run.stdout) if ok else run.stderr

        assert start('Поправь отступ кнопки')['cards']==['spacing']
        assert start('Проверь корзину без правок')['mode']=='audit'
        assert start('Создай мобильное приложение')['environments']==['phone']
        assert start('Отчёт','--mode','new','--profile','brand')['profile']=='brand'
        assert '--focus' in start('Передай Figma и HTML в разработку',ok=False)
        ticket=start('Передай форму из Figma в разработку','--scope','Вход','--keep','Футер',
                     '--reference','Макет 12')
        save(ticket,'task.json')
        linked=cli('init','demo',url,'--width',360,'--height',800,'--start','task.json')
        assert linked['scope']=='Вход' and linked['keep']=='Футер' and linked['start']['reference']=='Макет 12'
        assert 'project' not in linked['start']
        (base/'demo.html').write_text('demo')
        cli('init-html','demo','demo.html','--width',360,'--height',800,'--start','task.json',code=2)
        cli('init','demo',url+'&node-id=3-4','--width',360,'--height',800,code=2)
        cli('init','demo',url.replace('figma.com','figma.com.example'),'--width',360,'--height',800,code=2)
        plan=cli('init','demo',url,'--width',360,'--height',800)
        assert plan['source']['nodeId']=='1:2'
        save(plan)
        assert cli('check','plan.json',code=1)['open']
        plan.update(goal='Запись',scope='Форма',keep='Шапка',implementation='build-1')
        plan['target'].update(route='/order',module='src/order',designSystem='UI v1',dataContract='POST /order')
        plan['source']['revision']='42'
        plan['components'][0].update(name='Кнопка',entry='ui/Button',variant='primary',basis='Story Button')
        plan['tokens'][0].update(role='Отступ',design='gap/base',code='--gap')
        plan['states'][0].update(trigger='Войти',expected='Открыта форма',focus='Имя',fixture='test.ts',test='e2e form')
        plan['viewports'].append(dict(id='wide',width=980,height=700,dpr=1))
        save(plan)
        assert len(cli('check','plan.json')['pairs'])==2
        assert 'Открыта форма' in cli('report','plan.json')
        assert len(cli('check','plan.json','--qa',code=1)['missing'])==2
        first=base/'report.txt'
        first.write_text('Результат 1',encoding='utf8')
        for width in ('main','wide'):
            plan=cli('record','plan.json','default@'+width,'report.txt','--observed','Видна форма',
                     '--result','passed','--anchor',width)
            save(plan)
        assert cli('check','plan.json','--qa')['status']=='complete'
        assert cli('check','plan.json','--acceptance',code=1)['stages']['decision']=='missing'
        def assess(stage,env='product',result='passed',code=0):
            artifact=base/(stage+'.txt')
            artifact.write_text(stage+env+result,encoding='utf8')
            updated=cli('assess','plan.json',stage,artifact.name,'--environment',env,'--owner','reviewer',
                        '--result',result,'--observed','Сверено с эталоном',code=code)
            if not code:
                save(updated)
        assess('behavior','storybook')
        assess('visual')
        assert cli('check','plan.json','--acceptance',code=1)['stages']['behavior']=='preview'
        assess('decision',code=2)
        assess('behavior')
        assess('decision')
        assert cli('check','plan.json','--acceptance')['scope']=='acceptance'
        assert 'Решение ответственного' in cli('report','plan.json')
        (base/'visual.txt').write_text('changed')
        statuses=cli('check','plan.json','--acceptance',code=1)['stages']
        assert statuses['visual']=='stale' and statuses['decision']=='blocked'
        assess('visual',result='failed')
        assert cli('check','plan.json','--acceptance',code=1)['stages']['decision']=='stale'
        assess('decision',code=2)
        assess('visual')
        assess('decision')
        current=cli('record','plan.json','default@main','report.txt','--observed','Изменено',
                    '--result','passed','--anchor','main')
        save(current)
        assert cli('check','plan.json','--acceptance',code=1)['stages']['visual']=='stale'
        current['implementation']='build-2'
        save(current)
        assert cli('check','plan.json','--acceptance',code=1)['stages']['behavior']=='stale'
        plan['implementation']='build-2'
        save(plan)
        assert len(cli('check','plan.json','--qa',code=1)['missing'])==2
        plan['implementation']='build-1'
        save(plan)
        first.write_text('Другой результат',encoding='utf8')
        assert len(cli('check','plan.json','--qa',code=1)['missing'])==2
        cli('record','plan.json','default@main','plan.json','--observed','ok','--result','passed',code=2)
        plan['exceptions']={'bad@main':'нет'}
        save(plan)
        cli('check','plan.json',code=2)
        plan['exceptions']={}
        plan['evidence']={}
        save(plan)
        native=dict(schemaVersion=2,taskId='demo',source=dict(figmaUrl=url,nodeId='1:2',fileKey='Abc123',fileVersion='42'),
                    scope={'include':['Форма'],'exclude':['Шапка']},target=dict(route='/order',featureModule='src/order'),
                    viewports=plan['viewports'],states=[dict(id='default',applicability='required')],
                    evidenceModes=dict(behaviorOnly=dict(applicability='not-applicable'),responsiveOnly=dict(applicability='required')))
        cases=[dict(caseId=v['id'],taskId='demo',fileKey='Abc123',fileVersion='42',route='/order',
                    nodeId='1:2',state='default',viewport=v,fixture='test.ts',evidenceMode='responsive-only',
                    evidencePath=v['id']+'.json') for v in plan['viewports']]
        save(native,'task-contract.json')
        save(dict(schemaVersion=2,cases=cases),'capture-contract.json')
        assert cli('bridge','plan.json','.')['pairs']==2
        assert cli('from-native','.')['states'][0]['fixture']=='test.ts'
        extra=dict(cases[0],caseId='keyboard',evidenceMode='behavior-only')
        save(dict(schemaVersion=2,cases=cases+[extra]),'capture-contract.json')
        cli('bridge','plan.json','.',code=2)
        multi=cli('from-native','.')
        multi['implementation']='release'
        save(multi,'multi.json')
        assert cli('bridge','multi.json','.')['checks']==3
        assert cli('check','multi.json','--qa',code=1)['checks']==['main','wide','keyboard']
        saved=cli('record','multi.json','keyboard','report.txt','--observed','Tab','--result','passed')
        save(saved,'multi.json')
        assert len(cli('check','multi.json','--qa',code=1)['missing'])==2
        assert 'behavior-only' in cli('report','multi.json')
        extra['evidencePath']='changed.json'
        save(dict(schemaVersion=2,cases=cases+[extra]),'capture-contract.json')
        cli('bridge','multi.json','.',code=2)
        wide=dict(cases[1],nodeId='3:4',fixture='desktop.ts',evidenceMode='visual-reference',reference='wide.png')
        save(dict(schemaVersion=2,cases=[cases[0],wide]),'capture-contract.json')
        imported=cli('from-native','.')
        assert imported['states'][0]['byViewport']['wide']==dict(nodeId='3:4',fixture='desktop.ts')
        save(imported,'adapt.json')
        assert cli('bridge','adapt.json','.')['pairs']==2
        assert 'desktop.ts' in cli('report','adapt.json')
        cli('bridge','plan.json','.',code=2)
        imported['states'][0]['byViewport']['wide']['id']='wrong'
        save(imported,'adapt.json')
        cli('check','adapt.json',code=2)
        save(dict(schemaVersion=2,cases=cases[:1]),'capture-contract.json')
        cli('bridge','plan.json','.',code=2)
        cases[1]['fileVersion']='43'
        save(dict(schemaVersion=2,cases=cases),'capture-contract.json')
        cli('bridge','plan.json','.',code=2)
        (base/'node_modules').mkdir()
        (base/'node_modules'/'fake.stories.ts').touch()
        (base/'Button.stories.tsx').touch()
        (base/'tokens.css').touch()
        save({'scripts':{'build':'not executed'},'name':'project-ui','version':'1.4.0',
              'dependencies':{'react':'1','ui-kit':'https://example.invalid/private-source'}},'package.json')
        found=cli('discover','.')
        assert found['stories']==['Button.stories.tsx'] and found['tokens']==['tokens.css']
        assert found['packages'][0]['scripts']==['build']
        assert found['packages'][0]['declared']['react']=='1'
        (base/'pnpm-lock.yaml').write_text('lockfileVersion: 9')
        project=start('Собери новый лендинг','--project','.')['project']
        assert project['packages'][0]['declared']['react']=='1' and project['locks']==['pnpm-lock.yaml']
        assert project['packages'][0]['version']=='1.4.0' and 'private-source' not in str(project)
        folder=base/'html-to-react'
        folder.mkdir()
        (folder/'SKILL.md').write_text('example')
        assert cli('discover','.')['skills'][0]['path']=='html-to-react/SKILL.md'
        (folder/'page.html').write_text('<button>Test</button>')
        css=folder/'style.css'
        css.write_text('button { color: red }')
        init=['init-html','page','page.html','--root',folder,'--width','390','--height','844']
        cli(*init,'--asset','../report.txt',code=2)
        html=cli(*init,'--asset','style.css')
        assert html['states'][0]['selector']=='body' and len(html['source']['files'])==2
        plan['source']=html['source']
        del plan['states'][0]['nodeId']
        plan['states'][0]['selector']='button'
        save(plan)
        assert cli('check','plan.json','--root',folder)['status']=='complete'
        assert 'style.css' in cli('report','plan.json','--root',folder)
        cli('bridge','plan.json','.',code=2)
        for width in ('main','wide'):
            save(cli('record','plan.json','default@'+width,'report.txt','--observed','OK',
                     '--result','passed','--anchor',width,'--root',folder))
        assert cli('check','plan.json','--root',folder,'--qa')['status']=='complete'
        css.write_text('button { color: blue }')
        assert 'style.css' in cli('check','plan.json','--root',folder,'--qa',code=1)['open'][0]
        cli('record','plan.json','default@main','report.txt','--observed','OK',
            '--result','passed','--root',folder,code=2)
        css.unlink()
        assert 'Недоступен' in cli('check','plan.json','--root',folder,code=1)['open'][0]
        print('OK: discovery, plans, QA, drift, isolated CLI, paired v2 import and negative cases.')


if __name__=='__main__':
    verify()
