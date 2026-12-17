"""Small same-origin sandbox only. No API accepts a destination RPC, signing key or arbitrary call."""
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler
import argparse
import base64
import gzip
import json
import os
import re
import secrets
import signal
import time

from durable import COOKIE_AGE, Ledger, SessionBook, WorkerHTTP, notify_ready
from port import DEV_FEE, DevNode, Problem, ROOT, upload_terms

WEB = ROOT / 'web'
STATIC = {'/':('index.html','text/html; charset=utf-8'), '/app.js':('app.js','text/javascript'),
          '/lock.js':('lock.js','text/javascript'), '/lock-ui.js':('lock-ui.js','text/javascript'),
          '/fit.js':('fit.js','text/javascript'), '/base.css':('base.css','text/css'),'/style.css':('style.css','text/css'),'/ubuntu.woff2':('ubuntu.woff2','font/woff2'),
          '/ubuntu-license.txt':('ubuntu-license.txt','text/plain')}
for name in ('zip.js','backup.js','backup-ui.js'):
    STATIC['/'+name]=(name,'text/javascript')
for lang in ('en','ko','de','fr','es'):
    STATIC['/'+lang+'.json']=(lang+'.json','application/json')


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, value, mime='application/json', status=200, sid=None):
        data = value if isinstance(value,bytes) else json.dumps(value,ensure_ascii=False).encode()
        compressed = (not mime.startswith(('font/', 'application/octet-stream')) and
                      self.command == 'GET' and self.path.split('?',1)[0] in STATIC and
                      'gzip' in self.headers.get('Accept-Encoding','').lower().split(', '))
        if compressed:
            data = gzip.compress(data, compresslevel=5, mtime=0)
        self.send_response(status)
        if compressed:
            self.send_header('Content-Encoding','gzip')
            self.send_header('Vary','Accept-Encoding')
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(data)))
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; "
                         "img-src 'self' blob: data:; media-src blob:; connect-src 'self'; font-src 'self'; "
                         "base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'")
        if sid:
            cookie = 'portdev='+sid+'; Path=/; HttpOnly; SameSite=Strict'
            if self.server.origin:
                cookie += '; Secure'
            if self.server.node.ledger:
                cookie += '; Max-Age='+str(COOKIE_AGE)
            self.send_header('Set-Cookie',cookie)
        self.end_headers()
        self.wfile.write(data)

    def session(self):
        cookies=SimpleCookie()
        cookies.load(self.headers.get('Cookie',''))
        cookie=cookies.get('portdev')
        self.sid=cookie.value if cookie else None
        return self.server.sessions.get(self.sid)

    def drive_state(self, state, session):
        # Enrich only the HTTP view, keeping migration snapshots unchanged.
        view = dict(state, activity=session['activity'] if session else [])
        if session:
            terms = upload_terms()
            try:
                terms['balance'] = self.server.node._upload_balance(session['address'])
            except (KeyError, OSError, Problem, ValueError):
                pass
            view['uploadTerms'] = terms
        return view

    def handle_one(self, write):
        self.connection.settimeout(18)
        node=self.server.node
        origin=self.server.origin
        host=self.headers.get('Host','')
        origins={origin} if origin else {f'http://{name}:{self.server.server_port}' for name in ('127.0.0.1','localhost')}
        if host not in {s.split('://')[1] for s in origins}:
            return self.reply({'error':'host'},status=403)
        path=self.path.split('?',1)[0]
        if not write and path in STATIC:
            name,mime=STATIC[path]
            return self.reply((WEB/name).read_bytes(), mime)
        session=self.session()
        who=session['address'] if session else None
        if not write:
            if path=='/api/state':
                return self.reply(self.drive_state(node.state(who), session),
                                  sid=self.sid if session and node.ledger else None)
            page=re.fullmatch(r'/api/mine/([0-9]{1,8})',path)
            if page:
                if not who:
                    return self.reply({'error':'wallet'},status=401)
                return self.reply(json.loads(node.render('mine/'+who+'/'+page[1])))
            record=re.fullmatch(r'/api/record/([1-9][0-9]{0,11})',path)
            if record:
                return self.reply(json.loads(node.render('record/'+record[1])))
            match=re.fullmatch(r'/api/(manifest|content)/([0-9a-f]{32})/([0-9]{1,9})',path)
            if match:
                kind,ident,rev=match.groups()
                if kind=='manifest':
                    return self.reply(node.manifest(ident,int(rev)))
                _,data=node.read_file(ident,int(rev))
                return self.reply(data,'application/octet-stream')
            return self.reply({'error':'missing'},status=404)
        if self.headers.get('Origin') not in origins or self.headers.get('X-Portleaf')!='dev' or \
           self.headers.get_content_type()!='application/json':
            return self.reply({'error':'origin'},status=403)
        length=int(self.headers.get('Content-Length','0'))
        if length<=0 or length>352000:
            raise Problem('size')
        body=json.loads(self.rfile.read(length))
        if not isinstance(body,dict):
            raise Problem('format')
        if path=='/api/start':
            sid=self.sid if who and node.ledger else None
            if not who:
                with node.lock:
                    if len(self.server.sessions)>=128:
                        raise Problem('full')
                    who=node.open_account()
                    sid=secrets.token_hex(32)
                    session={'address':who,'activity':[]}
                    self.server.sessions[sid]=session
            return self.reply(self.drive_state(node.state(who), session),sid=sid)
        if not who:
            return self.reply({'error':'wallet'},status=401)
        if path=='/api/swap':
            result=node.swap(who, body['asset'],body['amount'],body['minimum'])
            info=result['state']['swap']
            event={'kind':'swap','id':info['lastId'],'asset':info['lastIn'],'amount':info['lastAmount'],'out':info['lastOut']}
        elif path=='/api/files':
            raw=base64.b64decode(body['data'],validate=True)
            result=node.store(who,body['name'],body['mime'],raw,body.get('id',''),body.get('expected',0))
            meta=result['file']
            event={'kind':'file','id':meta['id'],'name':meta['name'],'revision':meta['revision'],'digest':meta['digest']}
            fee = len(result['receipts']) * DEV_FEE
            if result.get('debit', -1) >= fee:
                event['cost'] = dict(fee=fee, deposit=result['debit']-fee, debit=result['debit'])
        else:
            return self.reply({'error':'missing'},status=404)
        # The session index is bounded. All content reads still query Gno.
        event.update(receipts=result['receipts'],time=int(time.time()))
        with node.lock:
            session['activity'].insert(0,event)
            del session['activity'][20:]
            self.server.sessions[self.sid]=session
            result['state']=self.drive_state(result['state'],session)
        return self.reply(result)

    def respond(self, write):
        try:
            self.handle_one(write)
        except (BrokenPipeError,ConnectionResetError):
            pass
        except Problem as exc:
            self.reply({'error':str(exc)}, status=409)
        except (ValueError,TypeError,KeyError,UnicodeError):
            self.reply({'error':'format'},status=400)
        except Exception:
            self.reply({'error':'node'},status=503)

    def do_GET(self):
        self.respond(False)

    def do_POST(self):
        self.respond(True)


def make_server(port=8186,seed=True,*,ledger=None):
    http=WorkerHTTP(('127.0.0.1', port), Handler)
    http.origin=os.environ.get('PORT_ORIGIN','')
    try:
        http.node=DevNode(ledger=ledger)
        http.sessions=SessionBook(ledger)
        if seed and not ledger:
            for name in ('Studio.webp','Orbit.mp4','Horizon.webp'):
                mime='video/mp4' if name.endswith('.mp4') else 'image/webp'
                http.node.store(http.node.treasury,name,mime,(ROOT/'examples'/name).read_bytes())
        return http
    except BaseException:
        http.server_close()
        if hasattr(http,'node'):http.node.close()
        raise


if __name__=='__main__':
    def shutdown(*_):
        raise KeyboardInterrupt
    signal.signal(signal.SIGTERM,shutdown)
    os.umask(0o077)
    parser=argparse.ArgumentParser()
    parser.add_argument('--persistent',action='store_true')
    args=parser.parse_args()
    ledger=Ledger.service('realm') if args.persistent or os.getenv('STATE_DIRECTORY') else None
    service=make_server(int(os.environ.get('LAB_PORT','8186')),ledger=ledger)
    try:
        notify_ready()
        print('Portleaf drive · private development chain',flush=True)
        service.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        service.server_close()
        service.node.close()
    if ledger:
        from ledger_admin import backup
        result = backup(ledger.root.parent, ledger.folder, ledger.key)
        print('Portleaf snapshot', result['backup'], flush=True)
