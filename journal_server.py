"""Worker for development records and test sends. Only the gateway knows this loopback port."""
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler
import json
import os
import re
import secrets
import signal
import threading

from durable import COOKIE_AGE, Ledger, SessionBook, WorkerHTTP, notify_ready
from journal_node import JournalNode, Problem
from forum_meter import REALM as FORUM_REALM
import journal_reader

COOKIE = 'leafjournal'
POOL_COOKIE = 'leafpool'
POOL = re.compile(r'/journal/leaf/(state|(?:history|receipt)/(?:0|[1-9][0-9]{0,11}))')
STATE = re.compile(r'/journal/state/([01])')
LIST = re.compile(r'/journal/history/([01])/([0-9]{1,6})')
ENTRY = re.compile(r'/journal/entry/([1-9][0-9]{0,11})')
FORUM = re.compile(r'/journal/(head|boards|topics/(?:general|help|builders|markets|governance)/[0-9]{1,12}|thread/[1-9][0-9]{0,11}/[0-9]{1,7})')
ESTIMATE = re.compile(r'/journal/estimate/(general|help|builders|markets|governance)/(0|[1-9][0-9]{0,11})/(0|[1-9][0-9]{0,2})/([1-9][0-9]{0,3})')
REWARDS = re.compile(r'/journal/rewards/((?:state|head)/[01]|(?:history|receipt)/(?:0|[1-9][0-9]{0,11})|'
                     r'posts/[01]/[1-9][0-9]{0,11}(?:,[1-9][0-9]{0,11}){0,7})')
READ = (STATE, LIST, ENTRY, FORUM, ESTIMATE, POOL, REWARDS, journal_reader.PAGE)
WRITE = ('/journal/start', '/journal/save', '/journal/send', '/journal/post', '/journal/leaf/start', '/journal/leaf/swap',
         '/journal/rewards/swap', '/journal/rewards/thank')


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, value, status=200, sid=None, mime='application/json'):
        raw = value if isinstance(value, bytes) else json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode()
        self.send_response(status)
        self.send_header('Content-Type', mime)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Length', str(len(raw)))
        if sid:
            name = POOL_COOKIE if self.path.startswith('/journal/leaf/') else COOKIE
            token = f'{name}={sid}; Path=/; SameSite=Strict; HttpOnly'
            if self.server.node.ledger:
                token += '; Max-Age='+str(COOKIE_AGE)
            self.send_header('Set-Cookie', token)
        self.end_headers()
        self.wfile.write(raw)

    def operation(self):
        s = self.server
        node = s.node
        path = self.path
        if (self.headers.get('Host') != '127.0.0.1:'+str(s.server_port) or
                self.headers.get('X-Portleaf') != 'journal' or self.headers.get('Origin') != s.origin):
            return self.reply({'error': 'origin'},403)
        if self.command=='GET' and (route := journal_reader.PAGE.fullmatch(path)):
            return self.reply(journal_reader.page(node, route),mime='text/html; charset=utf-8')
        jar = SimpleCookie()
        jar.load(self.headers.get('Cookie',''))
        pool = path.startswith('/journal/leaf/')
        if pool and not node.leaf:
            raise Problem('missing')
        if pool and self.command == 'POST' and node.rewards:
            raise Problem('archived')
        if path.startswith('/journal/rewards/') and not node.rewards:
            raise Problem('rewards_upgrade' if node.leaf else 'rewards_off')
        cookie = jar.get(POOL_COOKIE if pool else COOKIE)
        sid = cookie.value if cookie else ''
        users = (s.pool_sessions if pool else s.sessions).get(sid)
        if self.command == 'GET':
            if route := REWARDS.fullmatch(path):
                action, value, *extra = route[1].split('/')
                ident = int(value)
                if action == 'head':
                    return self.reply(node.rewards.head(users[ident] if users else None))
                if action == 'state':
                    state = node.rewards.state(users[ident] if users else None)
                    state.update(actor=ident, users=users or [])
                    return self.reply(state, sid=sid if users and node.ledger else None)
                if action == 'posts':
                    numbers = list(dict.fromkeys(map(int, extra[0].split(','))))
                    return self.reply(node.rewards.posts(users[ident] if users else None, numbers))
                if action == 'history':
                    return self.reply({'entries': node.rewards.history(ident)})
                return self.reply(node.rewards.proof(ident))
            if route := POOL.fullmatch(path):
                if route[1] == 'state':
                    state = node.leaf.state(users)
                    if node.rewards:
                        state['archived'] = True
                    return self.reply(state, sid=sid if users and node.ledger else None)
                action, ident = route[1].split('/')
                if action == 'history':
                    return self.reply({'entries': node.leaf.history(int(ident))})
                return self.reply(node.leaf.proof(int(ident)))
            if route := ESTIMATE.fullmatch(path):
                return self.reply(node.estimate(route[1], int(route[2]), int(route[3]), int(route[4])))
            if route := FORUM.fullmatch(path):
                if route[1]=='head':
                    with node.lock:
                        head = node.state(None)
                        head['forum'] = dict(realm=FORUM_REALM, posts=len(node.book.compact),
                                             newPage=node.book.new_page)
                    return self.reply(head)
                return self.reply(node.forum(route[1]))
            if route := STATE.fullmatch(path):
                actor = int(route[1])
                with node.lock:
                    value = node.state(users[actor] if users else None)
                    value.update(actor=actor, users=users or [])
                    if users:
                        value['history'] = node.history(users[actor])
                        value['other'] = node.state(users[1-actor])['balance']
                return self.reply(value,sid=sid if users and node.ledger else None)
            if route := LIST.fullmatch(path):
                if not users:
                    return self.reply({'error': 'wallet'},401)
                return self.reply(node.history(users[int(route[1])],int(route[2])))
            if route := ENTRY.fullmatch(path):
                return self.reply(node.proof(int(route[1])))
            return self.reply({'error': 'missing'},404)
        if path not in WRITE:
            return self.reply({'error': 'missing'},404)
        if (self.headers.get_content_type()!='application/json' or self.headers.get('Transfer-Encoding') or
                len(self.headers.get_all('Content-Length',[]))!=1):
            return self.reply({'error': 'format'},400)
        length = int(self.headers['Content-Length'])
        if not 0 < length <= (48000 if path=='/journal/save' else 12000 if path=='/journal/post' else 2048):
            raise Problem('size')
        body = json.loads(self.rfile.read(length))
        if not isinstance(body,dict):
            raise Problem('format')
        if path == '/journal/leaf/start':
            if body:
                raise Problem('format')
            with node.lock:
                if not users:
                    if len(s.pool_sessions) >= 128:
                        raise Problem('full')
                    users = node.leaf.open_account()
                    sid = secrets.token_hex(32)
                    s.pool_sessions[sid] = users
                state = node.leaf.state(users)
            return self.reply(state, sid=sid)
        if path == '/journal/leaf/swap':
            if not users:
                return self.reply({'error': 'wallet'}, 401)
            return self.reply(node.leaf.swap(users, body))
        if path == '/journal/start':
            if body:
                raise Problem('format')
            with node.lock:
                if not users:
                    if len(s.sessions)>=128:
                        raise Problem('full')
                    users = [node.open_account(), node.open_account()]
                    sid = secrets.token_hex(32)
                    s.sessions[sid] = users
            return self.reply({'users': users},sid=sid)
        if not users:
            return self.reply({'error':'wallet'},401)
        actor = body['actor']
        if type(actor) is not int or actor not in (0,1) or body.get('address') != users[actor]:
            raise Problem('wallet')
        if path == '/journal/rewards/swap':
            return self.reply(node.rewards.swap(users[actor], body))
        if path == '/journal/rewards/thank':
            return self.reply(node.rewards.thank(users[actor], body))
        base = {'actor','address','nonce'}
        if path == '/journal/save' and set(body)==base|{'content','title','digest','kind','mime'}:
            return self.reply(node.save(users[actor],body))
        if path=='/journal/post' and set(body)==base|{'board','title','topic','text','digest','estimate'}:
            return self.reply(node.post(users[actor],body))
        if path == '/journal/send' and set(body)==base|{'to','amount'}:
            return self.reply(node.send(users[actor], body['to'],body['amount'],body['nonce']))
        raise Problem('format')

    def respond(self):
        self.connection.settimeout(15)
        if not self.server.slots.acquire(blocking=False):
            return self.reply({'error':'busy'},503)
        try:
            self.operation()
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Problem as exc:
            self.reply({'error': str(exc)},409)
        except (KeyError, TypeError, ValueError, RecursionError):
            self.reply({'error':'format'},400)
        except Exception:
            self.reply({'error':'node'},503)
        finally:
            self.server.slots.release()

    do_GET = do_POST = respond


def make_server(port=8193, *, ledger=None):
    server = WorkerHTTP(('127.0.0.1',port),Handler)
    server.slots = threading.BoundedSemaphore(8)
    server.origin = 'http://127.0.0.1:'+str(server.server_port)
    try:
        server.node = JournalNode(ledger=ledger, leaf=bool(ledger and ledger.has_leaf),
                                  rewards=ledger is None or ledger.has_rewards)
        server.sessions = SessionBook(ledger)
        server.pool_sessions = SessionBook(ledger, leaf=True) if server.node.leaf else None
        return server
    except BaseException:
        if hasattr(server, "node"):
            server.node.close()
        server.server_close()
        raise


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument('--persistent', action='store_true')
    args = parser.parse_args()
    os.umask(0o077)

    def stop(*_):
        raise KeyboardInterrupt
    signal.signal(signal.SIGTERM,stop)
    ledger = Ledger.service('journal') if args.persistent else None
    server = make_server(int(os.environ.get('JOURNAL_PORT','8193')),ledger=ledger)
    try:
        notify_ready()
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        server.node.close()
    if ledger:
        from ledger_admin import backup
        backup(ledger.root.parent,ledger.folder,ledger.key)
