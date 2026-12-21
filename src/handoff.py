"""Design handoff. No external dependencies or execution of project code."""
import argparse
import hashlib
import json
import math
import os
import re
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

FRONT = ('figma-to-react','html-to-react','frontend-ui-engineering','frontend-testing','test-audit',
         'modular-react','openapi','tanstack-query','playwright-best-practices',
         'prototype','openspec-test-strategy','vitest','api-and-interface-design',
         'browser-testing-with-devtools','typescript-magician','vite','vercel-composition-patterns',
         'vercel-react-best-practices','incremental-implementation','code-simplification',
         'domain-discovery','user-stories','gap-analysis','new-design','openspec-nfr',
         'openspec-trace-change','openspec-verify-requirements','openspec-check-conflicts',
         'openspec-exploratory-testing','openspec-run-e2e','openspec-user-story','openspec-tech-change',
         'brd-creator','srs-creator','chtz-writer','pmi-creator','bpmn-modeler','sequence-diagram',
         'admin-guide-writer','user-docs-writer','restapi-designer-skill','domain-model-generator',
         'database-designer','ddd-service-architect','estimates','tech-design-review','deslop',
         'ctz-defect-report','kaiten-bug-report-wp','kaiten-retest','backend-tests','backend-arch-check',
         'doctrine-migrations','doctrine-queries','symfony-messenger','symfony-security-review','symfony-upgrade')
SKIP = {'.git','node_modules','vendor','.venv','.next','.nuxt','coverage','target',
        'dist','build','out','storybook-static','artifacts','__pycache__','team-local'}
ID = re.compile(r'[a-z0-9][a-z0-9_-]*')
NODE = re.compile(r'\d+:\d+')


def need(condition, message):
    if not condition:
        raise ValueError(message)


def digest(data):
    return 'sha256:' + hashlib.sha256(data).hexdigest()


def read(path):
    def unique(pairs):
        result = {}
        for key, value in pairs:
            need(key not in result, 'Повтор поля ' + key)
            result[key] = value
        return result
    doc = json.loads(path.read_text(encoding='utf-8-sig'), object_pairs_hook=unique)
    need(isinstance(doc, dict), 'Нужен объект JSON')
    return doc


def filled(value):
    return isinstance(value, str) and value.strip().casefold() not in ('','todo','tbd','?','...','уточнить')


def source(url):
    u = urlsplit(url)
    m = re.fullmatch(r'/(?:design|file)/([a-zA-Z0-9]+)(?:/[^/]*)?/?', u.path)
    ids = parse_qs(u.query, keep_blank_values=True).get('node-id', [])
    need(u.scheme == 'https' and u.netloc in ('figma.com','www.figma.com') and m
         and len(ids) == 1 and NODE.fullmatch(ids[0].replace('-', ':')),
         'Нужна HTTPS-ссылка на один узел Figma с параметром node-id')
    return m[1], ids[0].replace('-', ':')


def discover(root):
    root = root.resolve(strict=True)
    need(root.is_dir(), 'Укажи папку целевого проекта')
    found = {k: [] for k in ('instructions','skills','maps','stories','tokens','packages','contracts','changes','storyIndexes','locks')}
    for folder, dirs, names in os.walk(root):
        base = Path(folder)
        if 'storybook-static' in dirs:
            for entry in ('index.json','stories.json'):
                index = base/'storybook-static'/entry
                if index.is_file() and index.resolve()==index:
                    found['storyIndexes'].append(index.relative_to(root).as_posix())
        if base.name=='changes' and base.parent.name=='openspec':
            dirs[:] = [d for d in dirs if d != 'archive']
        if base.parent.name=='changes' and base.parent.parent.name=='openspec' and base.name!='archive':
            if 'proposal.md' in names or 'specs' in dirs or 'design.md' in names or 'tasks.md' in names:
                found['changes'].append(base.relative_to(root).as_posix())
        dirs[:] = sorted(d for d in dirs if d not in SKIP and not d.startswith(('.tmp','.cache','.build'))
                         and not (base / d).is_symlink() and (base / d).resolve() == base / d)
        for name in sorted(names):
            p = base / name
            if p.is_symlink():
                continue
            rel = p.relative_to(root).as_posix()
            lower = name.lower()
            if lower in ('agents.md','claude.md','design.md','harness.md','contributing.md'):
                found['instructions'].append(rel)
            elif name == 'SKILL.md' and base.name in FRONT:
                found['skills'].append({'path':rel, 'sha256':digest(p.read_bytes())})
            elif lower in ('components-map.md','components.json','custom-elements.json','stories.json') or '.figma.' in lower:
                found['maps'].append(rel)
            elif '.stories.' in lower or base.name == '.storybook' and lower.startswith('main.'):
                found['stories'].append(rel)
            elif re.search(r'(?:tokens?|theme|variables|tailwind\.config|globals)\.(css|scss|less|json|ts|js|mjs)$', lower):
                found['tokens'].append(rel)
            elif lower in ('openapi.yaml','openapi.json','openapi.yml','swagger.json','task-contract.json','capture-contract.json'):
                found['contracts'].append(rel)
            elif lower in ('package-lock.json','yarn.lock','pnpm-lock.yaml','bun.lock','bun.lockb'):
                found['locks'].append(rel)
            elif name == 'package.json':
                try:
                    pkg = read(p)
                    deps = {**pkg.get('dependencies',{}), **pkg.get('devDependencies',{})}
                    found['packages'].append({'path':rel,'name':pkg.get('name'),'version':pkg.get('version'),
                        'scripts':sorted(pkg.get('scripts',{})), 'entries':sorted(pkg['exports'])
                        if isinstance(pkg.get('exports'),dict) else [],
                        'libraries':sorted(k for k in deps if re.search(r'ui|design|theme|tokens|react|vue|storybook|playwright|vitest|tailwind|angular|svelte|kubb|^next$|stryker',k))})
                    # URLs and private registry credentials do not belong in a design brief.
                    found['packages'][-1]['declared'] = {
                        k:deps[k] if isinstance(deps[k],str) and re.fullmatch(
                            r'(?:workspace:)?[a-zA-Z0-9.*~^<>=| +_-]+', deps[k]) else 'см. манифест'
                        for k in found['packages'][-1]['libraries']}
                except (ValueError,TypeError,AttributeError):
                    found['packages'].append({'path':rel,'error':'Проверь манифест'})
    return found


def story_index(path):
    doc = read(path)
    entries = doc.get('entries',doc.get('stories'))
    need(isinstance(entries,dict),'Нужен индекс Storybook с entries или stories')
    stories = {}
    for key, row in entries.items():
        if row.get('type','story' if 'entries' not in doc else None) != 'story':
            continue
        need(filled(key) and key==row.get('id',key) and filled(row.get('name')) and
             filled(row.get('title',row.get('kind'))),'Проверь историю '+key)
        stories[key] = dict(title=row.get('title',row.get('kind')),name=row['name'],
                            importPath=row.get('importPath',''),hash=manifest_hash(row))
    need(stories,'В индексе нет историй компонентов')
    return stories


def spec_index(folder):
    """Read one change, including nested workspaces. Never execute its hooks."""
    root = folder.resolve(strict=True)
    need(root.is_dir() and root.name not in ('archive','changes') and
         'openspec/changes/archive/' not in root.as_posix()+'/', 'Укажи одно открытое изменение')
    files, rows, findings = {}, {}, []
    for path in sorted(root.rglob('spec.md')):
        relative = path.relative_to(root)
        if 'specs' not in relative.parts or any(x in SKIP or x=='archive' for x in relative.parts):
            continue
        need(path.resolve()==path,'Не используй ссылку вместо спецификации')
        name = relative.as_posix()
        data = path.read_bytes()
        files[name] = digest(data)
        req, fence, section, count = None, '', '', 0
        for line, raw in enumerate(data.decode('utf-8-sig').splitlines()+['## '],1):
            delimiter = re.match(r'^ {0,3}(`{3,}|~{3,})',raw)
            if fence:
                if raw.strip().startswith(fence) and not raw.strip().strip(fence[0]):
                    fence = ''
                continue
            if delimiter:
                fence = delimiter[1]
                continue
            at = name+':'+str(line)
            if re.match(r'^#{1,3}\s',raw):
                if req and not count:
                    findings.append(req[0]+' · нет сценария')
                req = None
            if raw.startswith('## '):
                section = raw[3:].strip()
                if re.match(r'(REMOVED|RENAMED)\b',section,re.I):
                    findings.append(at+' · отдельно сверить удаление или переименование')
            m = re.match(r'^### Requirement(?:\s+([^:]+))?:\s*(.+?)\s*$',raw)
            if m:
                req, count = (at,m[2],section),0
                continue
            m = re.match(r'^#### Scenario(?:\s+([^:]+))?:\s*(.+?)\s*$',raw)
            if m and req:
                count += 1
                rows[at] = dict(requirement=req[1],section=req[2],scenario=m[2],source=req[0])
            elif re.match(r'^\s*#+\s*(Requirement|Scenario)\b',raw,re.I):
                findings.append(at+' · проверь заголовок и родительское требование')
        if fence or not any(r['source'].startswith(name+':') for r in rows.values()):
            findings.append(name+' · проверь структуру спецификации')
    need(files,'Не найдены specs/**/spec.md в выбранном изменении')
    return dict(files=files,scenarios=rows,review=findings)


def trace_gaps(plan, cases, change, stories):
    problems = []
    trace = plan.get('trace',{})
    if 'spec' in trace:
        need(change,'Укажи --change для повторной сверки требований')
        spec = trace['spec']
        if spec_index(change)!=spec:
            problems.append('Изменились требования или состав файлов. Обнови трассировку')
        decisions = trace.get('decisions',{})
        need(isinstance(decisions,dict) and set(decisions)<=set(spec['review']), 'Проверь решения по спецификации')
        for issue in spec['review']:
            decision = decisions.get(issue,{})
            if not all(filled(decision.get(k)) for k in ('owner','resolution','basis')):
                problems.append(issue)
        links = trace['links']
        need(isinstance(links,dict) and set(links)==set(spec['scenarios']),'Проверь список сценариев')
        for key,row in links.items():
            checks = row['checks']
            need(isinstance(checks,list) and len(set(checks))==len(checks)
                 and set(checks)<=set(cases),'Неизвестная или повторная проверка · '+key)
            if not checks or not filled(row.get('owner')):
                problems.append(key+' · укажи владельца и проверки')
    else:
        need(not change,'Сначала привяжи требования через trace')
    if 'stories' in trace:
        need(stories,'Укажи --stories для повторной сверки Storybook')
        current = story_index(stories)
        for c in plan['components']:
            story = c.get('story')
            if not filled(story):
                if not filled(c.get('storyReason')):
                    problems.append(c['name']+' · укажи story или причину отсутствия')
            elif story not in current or current[story]!=trace['stories'].get(story):
                problems.append('История отсутствует или изменилась · '+story)
    else:
        need(not stories and not any(c.get('story') for c in plan['components']),
             'Сначала привяжи индекс через trace')
    return problems


def template(args):
    if args.command == 'init-html':
        root = args.root.resolve(strict=True)
        paths = [args.html] + args.asset
        files = {}
        for path in paths:
            need(not path.is_absolute(), 'Укажи путь от корня исходников')
            name = path.as_posix()
            files[name] = evidence_file(root, name)
        need(args.html.suffix.lower() in ('.html', '.htm'), 'Укажи HTML-файл')
        origin = dict(kind='html', entry=args.html.as_posix(), files=files, revision=manifest_hash(files))
        ref = {'selector':'body'}
    else:
        file_key, node = source(args.url)
        origin = dict(url=args.url,fileKey=file_key,nodeId=node,revision='')
        ref = {'nodeId':node}
    return {'version':1, 'task':args.task, 'goal':'', 'scope':'', 'keep':'',
            'source':origin,
            'target':{'route':'','module':'','designSystem':'','dataContract':''},
            'viewports':[{'id':'main','width':args.width,'height':args.height,'dpr':1}],
            'components':[{'name':'','decision':'reuse','entry':'','variant':'','basis':''}],
            'tokens':[{'role':'','design':'','code':''}],
            'states':[{'id':'default',**ref,'fixture':'','trigger':'','expected':'','focus':'','test':''}],
            'exceptions':{}, 'open':[], 'implementation':'', 'evidence':{}}


def manifest_hash(files):
    return digest(json.dumps(files,sort_keys=True,allow_nan=False).encode())


def source_gaps(plan, root):
    src = plan['source']
    problems = []
    for name, expected in src.get('files',{}).items():
        try:
            if evidence_file(root, name) != expected:
                problems.append('Изменился исходник · ' + name)
        except (ValueError,OSError):
            problems.append('Недоступен исходник · ' + name)
    return problems


def native_checks(task, capture):
    sizes = {dimensions(v):v['id'] for v in task['viewports']}
    return [{'id':c['caseId'], 'pair':c['state']+'@'+sizes[dimensions(c['viewport'])],
             'mode':c['evidenceMode'], 'hash':manifest_hash(c)} for c in capture['cases']]


def expand_checks(plan, pairs):
    if 'nativeChecks' not in plan:
        checks = pairs
    else:
        rows = plan['nativeChecks']
        need({r['pair'] for r in rows} == set(pairs), 'Покрытие контрактов изменилось')
        checks = {}
        for r in rows:
            need(filled(r['id']) and r['id'] not in checks, 'Повтор или пустой caseId')
            s,v = pairs[r['pair']]
            checks[r['id']] = (dict(s,mode=r['mode']),v)
    need(isinstance(plan['evidence'],dict) and set(plan['evidence']) <= set(checks),'Лишние результаты вне матрицы')
    return checks


def from_native(folder):
    task = read(folder / 'task-contract.json')
    capture = read(folder / 'capture-contract.json')
    src = task['source']
    first = task['viewports'][0]
    plan = template(argparse.Namespace(command='init',task=task['taskId'],url=src['figmaUrl'],
                                      width=first['width'],height=first['height']))
    plan['source']['revision'] = src['fileVersion']
    plan['scope'] = ', '.join(task['scope']['include'])
    plan['keep'] = ', '.join(task['scope']['exclude'])
    plan['target'].update(route=task['target']['route'],module=task['target']['featureModule'])
    plan['viewports'] = task['viewports']
    base = plan['states'][0]
    plan['states'] = []
    for row in task['states']:
        if row['applicability'] != 'required':
            continue
        matching = [c for c in capture['cases'] if c['state']==row['id']]
        refs = {}
        for v in task['viewports']:
            local = [c for c in matching if dimensions(c['viewport']) == dimensions(v)]
            nodes = {c['nodeId'] for c in local if c['evidenceMode']=='visual-reference'}
            fixtures = {c['fixture'] for c in local}
            pair = row['id']+'@'+v['id']
            need(local, 'Нет данных для ' + pair)
            need(len(nodes)<=1 and len(fixtures)==1,
                 'Раздели состояние по источникам или данным для ' + pair)
            refs[v['id']] = dict(nodeId=next(iter(nodes),local[0]['nodeId']),fixture=next(iter(fixtures)))
        default = refs[first['id']]
        state = dict(base,id=row['id'],**default)
        if any(ref != default for ref in refs.values()):
            state['byViewport'] = {k:r for k,r in refs.items() if r != default}
        plan['states'].append(state)
    plan['nativeChecks'] = native_checks(task,capture)
    bridge(plan,matrix(plan),folder)
    return plan


def dimensions(row):
    return (row['width'], row['height'], row['dpr'])


def matrix(plan):
    need(plan['version'] == 1 and ID.fullmatch(plan['task']), 'Проверь версию и id задачи')
    src = plan['source']
    html = src.get('kind') == 'html'
    if html:
        files = src['files']
        need(isinstance(files,dict) and src['entry'] in files and 'nativeChecks' not in plan
             and all(filled(p) and not Path(p).is_absolute() and '..' not in Path(p).parts for p in files)
             and src['revision']==manifest_hash(files), 'Проверь состав и версию HTML')
    else:
        key, node = source(src['url'])
        need((key,node) == (src['fileKey'], src['nodeId']), 'URL и источник расходятся')
    field, valid = ('selector',filled) if html else ('nodeId',NODE.fullmatch)
    for section in ('states','viewports','components','tokens'):
        rows = plan[section]
        need(isinstance(rows,list) and rows and all(isinstance(x,dict) for x in rows), 'Заполни ' + section)
        if section in ('states','viewports'):
            ids = [r['id'] for r in rows]
            need(all(ID.fullmatch(x) for x in ids) and len(ids)==len(set(ids)), 'Проверь id в ' + section)
    for v in plan['viewports']:
        w,h,dpr = dimensions(v)
        need(all(type(n) is int and n>0 for n in (w,h)) and type(dpr) in (float,int)
             and math.isfinite(dpr) and dpr>0, 'Ошибка размеров ' + v['id'])
    for row in plan['states']:
        need(valid(row[field]), 'Проверь ' + field + ' состояния ' + row['id'])
    pairs = {}
    for s in plan['states']:
        overrides = s.get('byViewport',{})
        need(isinstance(overrides,dict) and set(overrides) <= {v['id'] for v in plan['viewports']},
             'Проверь byViewport у ' + s['id'])
        for v in plan['viewports']:
            ref = overrides.get(v['id'],{})
            need(isinstance(ref,dict) and set(ref) <= {field,'fixture'} and
                 valid(ref.get(field,s[field])) and ('fixture' not in ref or filled(ref['fixture'])),
                 'Некорректный эталон ' + s['id']+'@'+v['id'])
            pairs[s['id']+'@'+v['id']] = (dict(s,**ref),v)
    skip = plan['exceptions']
    need(isinstance(skip,dict) and set(skip) <= set(pairs) and all(filled(v) for v in skip.values()),
         'Для исключения нужны существующая пара и причина')
    active = {k:v for k,v in pairs.items() if k not in skip}
    for section, index in [('states',0),('viewports',1)]:
        need(len({p[index]['id'] for p in active.values()})==len(plan[section]),'Исключены все проверки для одного из ' + section)
    expand_checks(plan,active)
    return active


def gaps(plan):
    checks = [(plan, ('goal','scope','keep'), ''), (plan['source'],('revision',),'source.'),
              (plan['target'], ('route','module','designSystem','dataContract'),'target.')]
    for row in plan['states']:
        checks.append((row, ('fixture','trigger','expected','focus','test'),row['id']+'.'))
    for i, row in enumerate(plan['components']):
        need(row['decision'] in ('reuse','compose','extend','new','pending'), 'Неизвестный способ реализации')
        checks.append((row,('name','entry','variant','basis'),'components.'+str(i)+'.'))
    for i, row in enumerate(plan['tokens']):
        checks.append((row,('role','design','code'),'tokens.'+str(i)+'.'))
    result = [prefix+k for row,fields,prefix in checks for k in fields if not filled(row.get(k))]
    result.extend('Решение по компоненту '+r['name'] for r in plan['components'] if r['decision']=='pending')
    need(isinstance(plan['open'],list) and all(filled(x) for x in plan['open']), 'Проверь список open')
    return result + plan['open']


def fingerprint(plan):
    snapshot = {k:v for k,v in plan.items() if k not in ('evidence','assessments')}
    return digest(json.dumps(snapshot,sort_keys=True,allow_nan=False).encode())


def evidence_file(base, relative):
    file = (base / relative).resolve(strict=True)
    need(base in file.parents and file.is_file() and file.stat().st_size>0, 'Нет локального подтверждения ' + relative)
    return digest(file.read_bytes())


def review(path, plan, cases):
    problems = []
    if not filled(plan.get('implementation')):
        problems.append('Нет версии реализации')
    seen = set()
    for pair in cases:
        row = plan['evidence'].get(pair)
        if not row:
            problems.append(pair + ' · нет проверки')
            continue
        if row.get('fingerprint') != fingerprint(plan):
            problems.append(pair + ' · изменился макет, план или версия реализации')
        if row.get('result') != 'passed' or not filled(row.get('observed')):
            problems.append(pair + ' · результат не подтверждён')
        try:
            actual = evidence_file(path.parent,row['file'])
            if actual != row['sha256']:
                problems.append(pair + ' · подтверждение изменилось')
            marker = (actual,row.get('anchor',''))
            if marker in seen:
                problems.append(pair + ' · повтор подтверждения без отдельного идентификатора теста')
            seen.add(marker)
        except (ValueError,OSError):
            problems.append(pair + ' · проверь файл подтверждения')
    return problems

def bridge(plan, cases, folder):
    """Check correspondence only. Native validators own final acceptance."""
    need(plan['source'].get('kind') != 'html', 'Контракты Figma неприменимы к HTML')
    task = read(folder / 'task-contract.json')
    capture = read(folder / 'capture-contract.json')
    need(task['schemaVersion']==capture['schemaVersion']==2,'Нужны контракты фронтенда v2')
    src, target = plan['source'], plan['target']
    key, node = source(task['source']['figmaUrl'])
    need(key == src['fileKey'] == task['source']['fileKey'] and node == task['source']['nodeId']
         and node in {src['nodeId']} | {s['nodeId'] for s,v in cases.values()}, 'Проверь узел контракта')
    need(filled(src['revision']) and src['revision'] == task['source']['fileVersion'], 'Версии Figma расходятся')
    need(task['taskId']==plan['task'] and task['target']['route']==target['route']
         and task['target']['featureModule']==target['module'], 'Задача, маршрут или модуль расходятся')
    sizes = {dimensions(v):v['id'] for v in task['viewports']}
    need(len(sizes)==len(task['viewports'])==len(plan['viewports']) and sizes=={dimensions(v):v['id'] for v in plan['viewports']},
         'Размеры или имена viewport расходятся')
    required = {s['id'] for s in task['states'] if s['applicability']=='required'}
    need(required=={s['id'] for s in plan['states']},'Набор обязательных состояний расходится')
    covered, ids, modes = set(), set(), set()
    for c in capture['cases']:
        need(c['caseId'] not in ids, 'Повтор caseId')
        ids.add(c['caseId'])
        pair = c['state']+'@'+sizes[dimensions(c['viewport'])]
        need(pair in cases and c['fileKey']==key and c['fileVersion']==src['revision']
             and c['taskId']==task['taskId'] and c['route']==target['route'], 'Другой контекст ' + pair)
        need(c['fixture']==cases[pair][0]['fixture'], 'Другие данные ' + pair)
        mode = c['evidenceMode']
        modes.add(mode)
        need(mode in ('visual-reference','responsive-only','behavior-only'), 'Неизвестный режим ' + pair)
        if mode=='visual-reference':
            need(c['nodeId']==cases[pair][0]['nodeId'] and c['reference'], 'Другой эталон ' + pair)
        else:
            need(c['nodeId'] in (node,cases[pair][0]['nodeId']) and c['evidencePath'], 'Нет привязки ' + pair)
        covered.add(pair)
    need(set(cases)==covered,'Пропущены пары ' + ', '.join(sorted(set(cases)-covered)))
    for name, mode in [('behaviorOnly','behavior-only'),('responsiveOnly','responsive-only')]:
        if task['evidenceModes'][name]['applicability']=='required':
            need(mode in modes, 'Нет обязательного режима ' + mode)
    if 'nativeChecks' in plan:
        need(plan['nativeChecks']==native_checks(task,capture),'Состав или параметры проверок изменились')
    else:
        need(len(ids)==len(covered),'Несколько проверок на пару. Импортируй через from-native')
    return {'pairs':len(covered),'checks':len(ids),'status':'aligned','scope':'cross-check only, run native verify-all separately'}


STAGES = {'behavior':'Поведение', 'visual':'Визуальная проверка', 'decision':'Решение ответственного'}


def assessment_key(plan, stage):
    base = [fingerprint(plan), plan['evidence']]
    if stage == 'decision':
        base += [plan.get('assessments',{}).get(k) for k in ('behavior','visual')]
    return manifest_hash(base)


def assessment_status(path, plan, pending, problems):
    entries = plan.get('assessments',{})
    need(isinstance(entries,dict) and set(entries) <= set(STAGES), 'Проверь раздел assessments')
    status = {'structure':'open' if pending else 'complete',
              'evidence':'open' if problems or pending else 'complete'}
    for stage in STAGES:
        row = entries.get(stage)
        if row is None:
            status[stage] = 'missing'
            continue
        need(isinstance(row,dict) and all(filled(row.get(k)) for k in ('owner','observed','file'))
             and row.get('result') in ('passed','failed') and row.get('environment') in ('product','storybook','prototype'),
             'Проверь поля оценки ' + stage)
        try:
            valid = (not Path(row['file']).is_absolute() and
                     evidence_file(path.parent,row['file']) == row.get('sha256') and
                     row.get('fingerprint') == assessment_key(plan,stage))
        except (ValueError,OSError):
            valid = False
        if not valid:
            status[stage] = 'stale'
        elif row['result'] == 'failed':
            status[stage] = 'failed'
        elif row['environment'] != 'product':
            status[stage] = 'preview'
        elif pending or problems or (stage == 'decision' and
                any(status[k] != 'passed' for k in ('behavior','visual'))):
            status[stage] = 'blocked'
        else:
            status[stage] = 'passed'
    return status


def render(plan, cases, pending, problems, status):
    def cell(v):
        return str(v or '—').replace('|','&#124;').replace('\n',' ').replace('<','&lt;').replace('>','&gt;')
    src = plan['source']
    html = src.get('kind') == 'html'
    field, label = ('selector','Селектор') if html else ('nodeId','Узел')
    origin = 'HTML · ' + cell(src['entry']) if html else '[Макет](' + src['url'] + ')'
    lines = ['# ' + cell(plan['task']), '', cell(plan['goal']), '', '## Границы', '',
             '- Изменяем ' + cell(plan['scope']), '- Сохраняем ' + cell(plan['keep']),
             '- ' + origin + ' · ' + cell(src['revision']),
             '- Сборка · ' + cell(plan.get('implementation'))]
    for k,title in [('route','Маршрут'),('module','Модуль'),('designSystem','Система'),('dataContract','Данные')]:
        lines.append('- '+title+' · '+cell(plan['target'].get(k)))
    def table(title, cols, rows):
        lines.extend(['','## '+title,'','| '+' | '.join(cols)+' |','|'+'---|'*len(cols)])
        for row in rows:
            lines.append('| '+' | '.join(map(cell,row))+' |')
    if 'start' in plan:
        info = plan['start']
        lines += ['- Эталон сравнения · ' + cell(info.get('reference')),
                  '- Харнесс · ' + cell(info.get('harness')) + ' · ' + cell(info.get('profile')) + ' / ' + cell(info.get('mode'))]
    labels = {'open':'есть пробелы','complete':'заполнено','missing':'нет записи','stale':'повторить проверку',
              'failed':'есть замечания','preview':'только демонстрация','blocked':'есть незакрытые проверки',
              'passed':'подтверждено'}
    titles = {'structure':'Заполнение плана','evidence':'Подтверждения по матрице',**STAGES}
    table('Приёмка реализации',['Этап','Статус','Среда','Ответственный','Наблюдение','Основание'],
          ([name,labels[status[key]],row.get('environment'),row.get('owner'),row.get('observed'),row.get('file')]
           for key,name in titles.items() for row in [plan.get('assessments',{}).get(key,{})]))
    if html:
        table('Исходные файлы',['Файл','SHA-256'],src['files'].items())
    table('Компоненты',['Элемент','Решение','Импорт','Вариант','Основание'],
          ([r.get(k) for k in ('name','decision','entry','variant','basis')] for r in plan['components']))
    trace = plan.get('trace',{})
    if 'stories' in trace:
        table('Storybook',['Элемент','История','Файл примера','Причина отсутствия'],
              ([c.get('name'),c.get('story'),trace['stories'].get(c.get('story'),{}).get('importPath'),
                c.get('storyReason')] for c in plan['components']))
    if 'spec' in trace:
        table('От требования до проверки',['Источник','Требование','Сценарий','Владелец','Проверки'],
              ([key,row['requirement'],row['scenario'],link.get('owner'),', '.join(link['checks'])]
               for key,row in trace['spec']['scenarios'].items() for link in [trace['links'][key]]))
        if trace['spec']['review']:
            table('Ручная сверка',['Вопрос','Владелец','Решение','Основание'],
                  ([issue,d.get('owner'),d.get('resolution'),d.get('basis')]
                   for issue in trace['spec']['review'] for d in [trace.get('decisions',{}).get(issue,{})]))
    table('Токены',['Роль','Макет','Код'],([r.get(k) for k in ('role','design','code')] for r in plan['tokens']))
    table('Поведение',['Состояние',label,'Данные','Действие','Результат','Фокус','Проверка'],
          ([s.get(k) for k in ('id',field,'fixture','trigger','expected','focus','test')] for s in plan['states']))
    native = 'nativeChecks' in plan
    columns = ['Проверка','Состояние и окно','Режим'] if native else ['Состояние и окно']
    table('Покрытие',columns+['Размер и DPR',label,'Данные','Заявлено','Наблюдение','Файл'],
          (([key,s['id']+'@'+v['id'],s.get('mode')] if native else [key]) +
           ['%s × %s · %s'%dimensions(v),s[field],s.get('fixture'),r.get('result','not-run'),r.get('observed'),r.get('file')]
           for key,(s,v) in cases.items() for r in [plan['evidence'].get(key,{})]))
    for title,items in [('Исключения',[k+' · '+v for k,v in plan['exceptions'].items()]),
                        ('Открытые вопросы',pending),('Пробелы проверки',problems)]:
        if items:
            lines.extend(['','## '+title,'']+['- '+cell(x) for x in items])
    return '\n'.join(lines)+'\n'


def main():
    parser = argparse.ArgumentParser(description='Передача макета и проверка покрытия')
    sub = parser.add_subparsers(dest='command',required=True)
    sub.add_parser('discover').add_argument('project',type=Path)
    sub.add_parser('from-native').add_argument('folder',type=Path)
    for action in ('init','init-html'):
        p = sub.add_parser(action)
        p.add_argument('task')
        if action=='init-html':
            p.add_argument('html',type=Path)
            p.add_argument('--root',type=Path,default=Path.cwd())
            p.add_argument('--asset',action='append',type=Path,default=[])
        else:
            p.add_argument('url')
        for key in ('width','height'):
            p.add_argument('--'+key,type=int,required=True)
        p.add_argument('--start',type=Path,help='Карточка из start --json')
    for action in ('check','report','record','assess','bridge','trace','inspect'):
        p = sub.add_parser(action)
        if action != 'inspect':
            p.add_argument('file',type=Path)
        if action not in ('bridge','inspect'):
            p.add_argument('--root',type=Path,help='Корень исходников HTML, по умолчанию каталог плана')
        if action != 'bridge':
            p.add_argument('--change',type=Path,help='Папка одного открытого изменения OpenSpec')
            p.add_argument('--stories',type=Path,help='Файл index.json или stories.json из Storybook')
        if action=='check':
            level = p.add_mutually_exclusive_group()
            level.add_argument('--qa',action='store_true')
            level.add_argument('--acceptance',action='store_true',help='Проверить приёмку целевой сборки')
        elif action=='assess':
            p.add_argument('stage',choices=STAGES)
            p.add_argument('artifact')
            p.add_argument('--owner',required=True)
            p.add_argument('--observed',required=True)
            p.add_argument('--environment',choices=('product','storybook','prototype'),required=True)
            p.add_argument('--result',choices=('passed','failed'),required=True)
        elif action=='record':
            p.add_argument('pair')
            p.add_argument('artifact')
            p.add_argument('--observed',required=True)
            p.add_argument('--result',choices=('passed','failed'),required=True)
            p.add_argument('--anchor',default='')
        elif action=='bridge':
            p.add_argument('folder',type=Path)
    args = parser.parse_args()
    def output(obj):
        print(json.dumps(obj,ensure_ascii=False,indent=2))
    if args.command=='discover':
        output(discover(args.project))
        return
    if args.command=='inspect':
        need(args.change or args.stories,'Укажи --change или --stories')
        result = {}
        if args.change:
            result['spec'] = spec_index(args.change)
        if args.stories:
            result['stories'] = story_index(args.stories)
        output(result)
        return
    if args.command=='from-native':
        output(from_native(args.folder))
        return
    if args.command in ('init','init-html'):
        plan = template(args)
        if args.start:
            ticket = read(args.start)
            need(ticket.get('schema')=='desrid-start/1' and filled(ticket.get('goal')),
                 'Нужна карточка start --json')
            if ticket.get('mode') == 'handoff':
                expected = 'html-map' if args.command == 'init-html' else 'figma-map'
                need(expected in ticket['cards'], 'Источник передачи расходится с маршрутом')
            for k in ('goal','scope','keep'):
                need(isinstance(ticket.get(k),str),'Проверь ' + k)
                plan[k] = ticket[k]
            plan['start'] = {k:ticket[k] for k in ('harness','mode','profile','reference','environments')}
        matrix(plan)
        output(plan)
        return
    path = args.file.resolve(strict=True)
    plan = read(path)
    cases = matrix(plan)
    if args.command=='bridge':
        output(bridge(plan,cases,args.folder))
        return
    pairs = list(cases)
    cases = expand_checks(plan,cases)
    changed = source_gaps(plan,(args.root or path.parent).resolve()) if plan['source'].get('kind')=='html' else []
    if args.command=='trace':
        need(args.change or args.stories,'Укажи --change или --stories')
        need(not changed, ', '.join(changed))
        trace = plan.setdefault('trace',{})
        if args.change:
            spec = spec_index(args.change)
            if trace.get('spec')!=spec:
                trace['spec'] = spec
                trace['links'] = {key:dict(owner='',checks=[]) for key in spec['scenarios']}
                trace['decisions'] = {key:dict(owner='',resolution='',basis='') for key in spec['review']}
        if args.stories:
            trace['stories'] = story_index(args.stories)
        output(plan)
        return
    changed += trace_gaps(plan,cases,args.change,args.stories)
    if args.command=='record':
        need(not changed, ', '.join(changed))
        need(args.pair in cases and filled(plan.get('implementation')) and filled(args.observed),
             'Проверь пару, наблюдение и версию реализации')
        need((path.parent / args.artifact).resolve()!=path and not Path(args.artifact).is_absolute(),
             'Укажи относительный путь к отдельному файлу')
        plan['evidence'][args.pair] = dict(file=args.artifact, sha256=evidence_file(path.parent,args.artifact),
            anchor=args.anchor, observed=args.observed, result=args.result, fingerprint=fingerprint(plan))
        output(plan)
        return
    pending = gaps(plan) + changed
    strict = args.command=='check' and args.acceptance
    inspect = args.command in ('report','assess') or strict
    problems = review(path,plan,cases) if inspect or args.qa else []
    if inspect:
        status = assessment_status(path,plan,pending,problems)
    if args.command=='assess':
        need(filled(plan.get('implementation')) and filled(args.owner) and filled(args.observed),
             'Нужны версия реализации, ответственный и наблюдение')
        need(not Path(args.artifact).is_absolute() and (path.parent/args.artifact).resolve()!=path,
             'Укажи относительный путь к отдельному файлу')
        need(not changed, ', '.join(changed))
        if args.stage=='decision':
            need(args.environment=='product','Решение относится к целевой сборке')
            if args.result=='passed':
                need(all(status[k]=='passed' for k in ('behavior','visual')),
                     'Проверь план, матрицу, поведение и внешний вид целевой сборки')
        plan.setdefault('assessments',{})[args.stage] = dict(
            owner=args.owner, observed=args.observed, environment=args.environment, result=args.result,
            file=args.artifact, sha256=evidence_file(path.parent,args.artifact),
            fingerprint=assessment_key(plan,args.stage))
        output(plan)
        return
    if args.command=='report':
        print(render(plan,cases,pending,problems,status))
        return
    if strict:
        problems += [title + ' · ' + status[key] for key,title in STAGES.items() if status[key]!='passed']
    output({'status':'open' if pending or problems else 'complete',
            'scope':'acceptance' if strict else 'evidence' if args.qa else 'plan',
            **({'stages':status} if strict else {}),
            'pairs':pairs,'checks':list(cases),'scenarios':len(plan.get('trace',{}).get('links',{})),
            'open':pending,'missing':problems})
    if pending or problems:
        sys.exit(1)


if __name__ == '__main__':
    try:
        main()
    except (ValueError,TypeError,KeyError,IndexError,AttributeError,OSError,OverflowError) as err:
        print('Ошибка передачи ·',err,file=sys.stderr)
        sys.exit(2)
