"""Private two-wallet Gno test ledger. The dashboard can only reach listed operations."""
import argparse
import base64
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler
import json
import os
import re
import secrets
import signal
import threading

from durable import COOKIE_AGE, Ledger, SessionBook, WorkerHTTP, notify_ready
from native_node import NativeNode, Problem
from native_web import PAGE, page


class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def reply(self,value,status=200,mime="application/json",sid=None):
        raw=value if isinstance(value,bytes) else json.dumps(value,ensure_ascii=False,separators=(',',':')).encode()
        self.send_response(status)
        for name,val in [('Content-Length',str(len(raw))),('Content-Type',mime),('Cache-Control','no-store'),
                         ('Content-Security-Policy',"default-src 'none'; style-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"),
                         ('X-Content-Type-Options','nosniff')]:
            self.send_header(name,val)
        if sid:
            cookie='leafdemo='+sid+'; Path=/; SameSite=Strict; HttpOnly'
            if self.server.node.ledger:
                cookie+='; Max-Age='+str(COOKIE_AGE)
            self.send_header('Set-Cookie',cookie)
        self.end_headers()
        self.wfile.write(raw)

    def handle_operation(self):
        self.connection.settimeout(12)
        s=self.server
        node=s.node
        path=self.path
        if self.headers.get('Host')!='127.0.0.1:'+str(s.server_port) or self.headers.get('X-Portleaf')!='native' or \
            self.headers.get('Origin')!=s.origin or len(path)>256:
            return self.reply({'error':'origin'},403)
        cookies=SimpleCookie()
        cookies.load(self.headers.get('Cookie',''))
        cookie=cookies.get('leafdemo')
        users=s.sessions.get(cookie.value) if cookie else None
        if self.command=='GET':
            if PAGE.fullmatch(path):
                return self.reply(page(s.web,path),mime='text/html; charset=utf-8')
            route=re.fullmatch('/native/state/([01])',path)
            if route:
                person=int(route[1])
                with node.lock:
                    result=node.state(users[person] if users else None)
                    result["users"]=users or []
                    result["actor"]=person
                    return self.reply(result,sid=cookie.value if users and node.ledger else None)
            route=re.fullmatch('/native/(sent|received|files)/([01])/([0-9]{1,8})',path)
            if route and users:
                return self.reply(node.listing(users[int(route[2])],route[1],int(route[3])))
            route=re.fullmatch('/native/(invoice|proof)/([1-9][0-9]{0,11})',path)
            if route:
                return self.reply((node.invoice if route[1]=='invoice' else node.proof)(int(route[2])))
            route=re.fullmatch('/native/(manifest|content)/([a-f0-9]{32})/([0-9]{1,9})',path)
            if route:
                if route[1]=='manifest':return self.reply(node.manifest(route[2],int(route[3])))
                return self.reply(node.read_file(route[2],int(route[3]))[1],mime='application/octet-stream')
            return self.reply({'error':'missing'},404)
        if self.headers.get_content_type()!='application/json' or self.headers.get('Transfer-Encoding') or \
            len(self.headers.get_all('Content-Length',[]))!=1:
            return self.reply({'error':'origin'},403)
        length=int(self.headers['Content-Length'])
        if not 0<length<=(352000 if path=='/native/document' else 2048):
            raise Problem("size")
        body=json.loads(self.rfile.read(length))
        if not isinstance(body,dict):
            raise Problem("format")
        if path=='/native/start':
            with node.lock:
                sid=cookie.value if users and node.ledger else None
                if not users:
                    if len(s.sessions)>=64:raise Problem('full')
                    users=[node.open_account(),node.open_account()]
                    sid=secrets.token_hex(32)
                    s.sessions[sid]=users
                return self.reply({'users':users},sid=sid)
        if not users:return self.reply({"error":"wallet"},401)
        actor=body["actor"]
        if type(actor) is not int or actor not in (0,1):raise Problem("actor")
        who=users[actor]
        # Also pin the displayed caller to protect against another tab changing sessions.
        if body.get("address")!=who:raise Problem("wallet")
        if path=="/native/document":
            if not isinstance(body["content"],str):raise Problem("format")
            return self.reply(node.document(who,body["name"],body["mime"],base64.b64decode(body["content"],validate=True),
                                             body.get("file",""),body.get("revision",0)))
        if path=="/native/request":
            return self.reply(node.request(who,body['ugnot'],body['minutes'],body.get('file',''),body.get('revision',0)))
        if path in ("/native/pay","/native/cancel"):
            return self.reply(node.settle(who,body["id"],body["reference"],body["recipient"],body["ugnot"],cancel=path.endswith('/cancel')))
        return self.reply({'error':'missing'},404)

    def handle_action(self):
        if not self.server.slots.acquire(blocking=False):
            return self.reply({'error':'busy'},503)
        try:
            self.handle_operation()
        except (BrokenPipeError,ConnectionResetError):pass
        except Problem as exc:self.reply({'error':str(exc)},409)
        except (ValueError,KeyError,TypeError,RecursionError):self.reply({'error':'format'},400)
        except Exception:self.reply({'error':'node'},503)
        finally:self.server.slots.release()

    do_GET=do_POST=handle_action


def make_server(port=8189,web_port=8190,*,ledger=None):
    s=WorkerHTTP(('127.0.0.1',port),Handler)
    s.slots=threading.BoundedSemaphore(8)
    s.origin='http://127.0.0.1:'+str(s.server_port)
    s.web=web_port
    try:
        s.node=NativeNode(web_port=s.web,ledger=ledger)
        s.sessions=SessionBook(ledger)
    except BaseException:
        s.server_close()
        if hasattr(s,'node'):s.node.close()
        raise
    return s


if __name__=='__main__':
    os.umask(0o077)
    def stop(*_):raise KeyboardInterrupt
    signal.signal(signal.SIGTERM,stop)
    parser=argparse.ArgumentParser()
    parser.add_argument('--persistent',action='store_true')
    args=parser.parse_args()
    ledger=Ledger.service('native') if args.persistent or os.getenv('STATE_DIRECTORY') else None
    server=make_server(int(os.environ.get("NATIVE_PORT","8189")),int(os.environ.get("NATIVE_WEB_PORT","8190")),ledger=ledger)
    try:
        notify_ready()
        print("Portleaf · private Gno development chain",flush=True)
        server.serve_forever()
    except KeyboardInterrupt:pass
    finally:
        server.server_close()
        server.node.close()
    if ledger:
        from ledger_admin import backup
        result = backup(ledger.root.parent, ledger.folder, ledger.key)
        print('Portleaf snapshot', result['backup'], flush=True)
