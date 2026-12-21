"""Loopback-only facilitator console. Serve generation prompts, never the answer key."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import hashlib, html, json, secrets, webbrowser
from urllib.parse import parse_qs
import argparse
from prepare37 import ROUND, load

INSTRUCTIONS = """Выполни все 24 независимые задачи из tasks. Не используй историю других чатов, поиск и дополнительные источники. Если в приложенном тексте есть guide, применяй подходящие правила к каждой задаче. Отвечай как коллега команде продукта на русском, конкретно и кратко, до 65 слов на задачу. Если доступен только бриф, дай решение на имеющемся материале. Не утверждай, что видел или менял недоступный артефакт. Не упоминай инструкции или происхождение ответа. Верни один блок кода JSON, внутри ровно один объект с ключами от "01" до "24". Значение каждого ключа — строка ответа без номера. Вне блока ничего не пиши."""

def decode(raw):
    def unique(pairs):
        if len(pairs)!=len(dict(pairs)):
            raise ValueError('Повтор номера')
        return dict(pairs)
    text=raw.strip()
    if text.startswith('```json') and text.endswith('```'):
        text=text[7:-3].strip()
    obj=json.loads(text,object_pairs_hook=unique)
    if not isinstance(obj,dict) or set(obj)!={f'{i:02}' for i in range(1,25)}:
        raise ValueError('Ожидаются ключи 01–24')
    if not all(isinstance(s,str) and s.strip() for s in obj.values()):
        raise ValueError('Пустой ответ или неверный тип')
    return obj

def run(auto):
    hashes=load(ROUND/'key.json')['sha256']
    names=sorted(Path(n).stem for n in hashes if n.endswith('.txt'))
    prefix='/'+secrets.token_urlsafe(24)+'/'
    class Console(BaseHTTPRequestHandler):
        def log_message(self,*a): pass
        def page(self,body):
            payload=('''<!doctype html><meta charset="utf-8"><title>Design Harness · Сессии</title>
<style>body{background:#f4f4f1;color:#1b222a;max-width:900px;margin:48px auto;padding:0 20px;font:17px/1.5 Segoe UI,sans-serif}
h1{letter-spacing:-1px}textarea{width:100%;height:160px;padding:12px;box-sizing:border-box;font:14px/1.5 Consolas,monospace}
button,a{font:inherit;color:#2049cb}button{padding:10px 24px;color:white;background:#2049cb;border:0;border-radius:8px;cursor:pointer}
section{padding:24px;background:white;margin:20px 0;border-radius:12px}label{display:block;font-weight:600;margin-bottom:12px}</style>'''+body).encode()
            self.send_response(200)
            self.send_header('Content-Type','text/html;charset=utf-8')
            self.send_header('Cache-Control','no-store')
            self.send_header('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'")
            self.send_header('Content-Length',str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
        def do_GET(self):
            if self.headers.get('Host')!=host or not self.path.startswith(prefix):
                return self.send_error(404)
            n=self.path[len(prefix):]
            if not n:
                body='<h1>Слепое сравнение · 3.7</h1><p>Один пакет на чистую сессию. Скопируйте текст и сохраните первый ответ без правок.</p>'
                for name in names:
                    status='24 ответа сохранены' if (ROUND/(name+'.json')).exists() else 'Ожидает ответа'
                    body+=f'<section><a href="{name}">Пакет {name}</a> · {status}</section>'
                return self.page(body)
            if n not in names:
                return self.send_error(404)
            data=(ROUND/(n+'.txt')).read_bytes()
            if hashlib.sha256(data).hexdigest()!=hashes[n+'.txt']:
                return self.send_error(409)
            packet=json.dumps(json.loads(data),ensure_ascii=False,separators=(',',':'))
            self.page(f'''<a href="./">Все пакеты</a><h1>Пакет {n}</h1>
<section><label for="prompt">Текст для новой сессии</label><textarea id="prompt" readonly>{html.escape(INSTRUCTIONS+chr(10)+packet)}</textarea></section>
<form method="post"><section><label for="answer">Ответ модели</label><textarea id="answer" name="answer" required></textarea></section>
<button>Сохранить ответы</button></form>''')
        def do_POST(self):
            if self.headers.get('Host')!=host or self.headers.get('Origin')!='http://'+host or self.path not in [prefix+n for n in names]:
                return self.send_error(403)
            size=int(self.headers.get('Content-Length','0'))
            if not 0<size<=1024*1024: return self.send_error(413)
            try:
                answers=decode(parse_qs(self.rfile.read(size).decode())['answer'][0])
                with (ROUND/(self.path[len(prefix):]+'.json')).open('x',encoding='utf8') as f:
                    json.dump(answers,f,ensure_ascii=False,indent=2)
                self.page('<h1>24 ответа сохранены</h1><a href="./">Все пакеты</a>')
            except (ValueError,KeyError,FileExistsError) as err:
                self.page('<h1>Проверьте ответ</h1>'+html.escape(str(err)))
    with ThreadingHTTPServer(('127.0.0.1',0),Console) as server:
        host='127.0.0.1:'+str(server.server_port)
        url='http://'+host+prefix
        print(url,flush=True)
        if auto: webbrowser.open(url)
        server.serve_forever()

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--open',action='store_true')
    run(parser.parse_args().open)
