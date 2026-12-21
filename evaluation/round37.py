"""Offline packaging and decoding for a three-condition review. No model calls."""
import argparse
import hashlib
import itertools
import json
from pathlib import Path
from collections import Counter

BASE = Path(__file__).resolve().parent
ROUND = BASE/'private'/'3.7'
ARMS = ('control','cards35','cards36')
LABELS = 'ABC'

def require(b, message):
    if not b:
        raise ValueError(message)

def load(path):
    def unique(items):
        require(len(items)==len(dict(items)), 'Повтор ключа в JSON')
        return dict(items)
    return json.loads(path.read_text(encoding='utf-8-sig'),object_pairs_hook=unique)

def compact(value):
    return json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(',',':'))

def assemble(base=ROUND):
    key = load(base/'key.json')
    expected = {key['files'][a]+'.txt' for a in ARMS}|{'suite'}
    require(len(expected)==4 and set(key['sha256'])==expected, 'Проверь список пакетов')
    for file,sha in key['sha256'].items():
        require(Path(file).name==file,'Неверный путь')
        path=base/('suite.json' if file=='suite' else file)
        require(hashlib.sha256(path.read_bytes()).hexdigest()==sha,'Изменены исходники прогона')
    cases=load(base/'suite.json')
    ids=[f'{i:02}' for i in range(1,25)]
    require(len(cases)==24 and set(key['order'])==set(ids) and
            all(len(c['criteria'])==2 for c in cases),'Нужны все задания с двумя критериями')
    require(Counter(tuple(x) for x in key['order'].values())==Counter({p:4 for p in itertools.permutations(ARMS)}),'Проверь баланс условий')
    outputs={}
    for a in ARMS:
        values=load(base/(key['files'][a]+'.json'))
        require(isinstance(values,dict) and set(values)==set(ids),'Нужно 24 ответа с номерами от 01 до 24')
        require(all(isinstance(x,str) and x.strip() for x in values.values()), 'Пропущен ответ')
        outputs[a]=values
    tasks=[]
    for i,c in zip(ids,cases):
        tasks.append(dict(id=i,title=c['prompt'],brief=c['files']['brief.md'],
                          criteria=[x['description'] for x in c['criteria']],
                          answers={label:outputs[a][i] for label,a in zip(LABELS,key['order'][i])}))
    rid=hashlib.sha256(compact(tasks).encode()).hexdigest()[:16]
    return dict(round=rid,tasks=tasks),key

def render(data):
    payload=compact(data).replace('<','\\u003c')
    return (BASE/'round37.html.in').read_text(encoding='utf8').replace('ROUND_DATA',payload)

def score(data,key,ballot):
    votes=ballot['votes']
    require(ballot['round']==data['round'] and set(votes)==set(key['order']),'Неверный раунд или пропущенные оценки')
    report={a:dict(points=0,full=0,preferred=0) for a in ARMS}
    details=[]
    for task in data['tasks']:
        i=task['id']
        row=votes[i]
        choice=row['pick']
        require(choice in ('A','B','C','tie','reject') and isinstance(row['why'],str) and row['why'].strip(),'Нужны выбор и причина по '+i)
        require(set(row['scores'])==set(LABELS),'Пропуск вариантов в '+i)
        d={'id':i,'pick':choice,'why':row['why']}
        for label,a in zip(LABELS,key['order'][i]):
            v=row['scores'][label]
            require(isinstance(v,list) and len(v)==2 and all(type(x)==int and x in (0,1) for x in v),'Нужны две оценки 0/1 по '+i)
            report[a]['points']+=sum(v)
            report[a]['full']+=int(sum(v)==2)
            report[a]['preferred']+=int(choice==label)
            if choice==label:
                d['pick']=a
            d[a]=v
        details.append(d)
    return dict(round=data['round'],maxPoints=48,summary=report,details=details)

def markdown(data, result):
    names=dict(control='Без правил',cards35='3.5¹',cards36='3.6',tie='Равны',reject='Ни один')
    rows=result['details']
    def clean(s):
        return ' '.join(s.split()).replace('|',r'\|')
    lines=['# Слепая оценка · серия 3.7','',f"Раунд `{data['round']}` · 24 задания · 72 ответа",
           '', '| Условие | Баллы из 48 | Оба критерия из 24 | Выбран первым |',
           '|---|---:|---:|---:|']
    for arm,s in result['summary'].items():
        lines.append(f"| {names[arm]} | {s['points']} | {s['full']} | {s['preferred']} |")
    counts=Counter(r['pick'] for r in rows)
    lines+=['',f"Равноценные варианты — {counts['tie']}. Отклонены все варианты — {counts['reject']}.",
            '', '¹ Для 3.5 восстановлены 45 карточек из снимка 3.6 без четырёх новых. Обе версии получили одинаковые общие правила.',
            '', '## Сравнение на одних и тех же заданиях','',
            '| Условия | Больше баллов у первого | Поровну | Больше у второго |','|---|---:|---:|---:|']
    for a,b in [('cards36','cards35'),('cards36','control'),('cards35','control')]:
        diff=[sum(r[a])-sum(r[b]) for r in rows]
        lines.append(f'| {names[a]} и {names[b]} | {sum(d>0 for d in diff)} | {diff.count(0)} | {sum(d<0 for d in diff)} |')
    lines+=['','## По заданиям','',
            'Цифры идут в порядке двух критериев задания. 1 означает, что ответ удовлетворяет критерию, 0 означает пропуск. Выбор для передачи команде учитывает также конкретность и ясность.',
            '', '| № | Задание | Без правил | 3.5¹ | 3.6 | Выбор | Почему |','|---|---|---|---|---|---|---|']
    missed=[]
    for task,r in zip(data['tasks'],rows):
        codes=[''.join(map(str,r[a])) for a in ARMS]
        lines.append('| '+' | '.join([r['id'],clean(task['title']),*codes,names[r['pick']],clean(r['why'])])+' |')
        for j,c in enumerate(task['criteria']):
            omitted=', '.join(names[a] for a in ARMS if not r[a][j])
            if omitted:
                missed.append(f"- {r['id']}.{j+1} · {clean(c)} — {omitted}")
    lines+=['','## Пропуски по критериям','',*(missed or ['Все критерии выполнены.']),'']
    return '\n'.join(lines)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--score',type=Path)
    parser.add_argument('--markdown',action='store_true',help='Print a Markdown report for --score')
    args=parser.parse_args()
    if args.markdown and not args.score:
        parser.error('--markdown requires --score')
    data,key=assemble()
    if args.score:
        result=score(data,key,load(args.score))
        print(markdown(data,result) if args.markdown else json.dumps(result,ensure_ascii=False,indent=2))
    else:
        (ROUND/'review.html').write_text(render(data),encoding='utf8')
        (ROUND/'review.json').write_text(compact(data),encoding='utf8')
        print(data['round'],len(data['tasks']))
