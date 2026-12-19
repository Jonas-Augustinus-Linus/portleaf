"""Private Portleaf gateway. Public-chain reads and opt-in notifications are isolated from gnodev."""
import gzip
from functools import lru_cache
import hashlib
from http.client import HTTPConnection
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import secrets
import signal
import threading
import time
from urllib.parse import parse_qsl, urlsplit

from durable import COOKIE_AGE, notify_ready
from hub import start, market_file, chain, signals, alerts, activity, bridge, markets, updates, dex, pool_orders, live, nodes
import journal_server as journal
from hub.transport import Invalid, Unavailable, RetryLater, Snapshots

market_download=lru_cache(maxsize=1)(market_file.build)

ROOT=Path(__file__).resolve().parent
APP=ROOT/'dashboard'
WEB=ROOT/'web'
STATIC={'/':(APP/'index.html','text/html; charset=utf-8'),
        '/check':(APP/'check.html','text/html; charset=utf-8'),
        '/trade':(APP/'trade.html','text/html; charset=utf-8'),
        '/Orbit.mp4':(ROOT/'examples'/'Orbit.mp4','video/mp4'),
        '/native.css':(APP/'native.css','text/css'),
        '/Portleaf-offline.html':(APP/'Portleaf-offline.html','application/octet-stream'),
        '/lab':(WEB/'index.html','text/html; charset=utf-8'),
        '/lock.js':(WEB/'lock.js','text/javascript'),'/lock-ui.js':(WEB/'lock-ui.js','text/javascript'),
        '/app.js':(WEB/'app.js','text/javascript'),'/fit.js':(WEB/'fit.js','text/javascript'),
        '/base.css':(WEB/'base.css','text/css'),'/style.css':(WEB/'style.css','text/css'),'/ubuntu.woff2':(WEB/'ubuntu.woff2','font/woff2'),
        '/ubuntu-license.txt':(WEB/'ubuntu-license.txt','text/plain')}
for name in ('zip.js','backup.js','backup-ui.js'):
    STATIC['/'+name]=(WEB/name,'text/javascript')
for name in (
    'about.css', 'about.js', 'archive.js', 'bills.css', 'chain-data.js', 'compare.css', 'compare.js', 'compose.js',
    'check.css', 'check.js', 'check-data.js',
    'connect.js', 'dashboard.css', 'dashboard.js', 'details.css', 'dex.css', 'dex.js', 'explore.js',
    'find-pools.css', 'find-pools.js', 'finder.css', 'finder.js', 'fingerprint.js', 'forum-list.js', 'forum.js', 'history.js',
    'journal.css', 'journal.js', 'leaf-codec.js', 'leaf-math.js', 'leaf.css', 'leaf.js', 'market.js',
    'native.js', 'network-news.css', 'network-news.js', 'news.js', 'nodes.js', 'notices.js',
    'paper.css', 'paper.js', 'pool-amounts.js', 'pool-math.js', 'pool-order.css', 'pool-order.js',
    'post-cost.js', 'price-details.js', 'prices-converter.js', 'prices.js', 'receipt-view.js',
    'reference.js', 'rewards-actions.js', 'rewards-math.js', 'rewards.css', 'rewards.js', 'routes.js',
    'screens.js', 'sha256.js', 'signer.js', 'solana.css', 'solana.js', 'start.css', 'swap-actions.js',
    'swap-review.js', 'tracking.js', 'transfer-form.js', 'verify.js', 'wallet-watch.css', 'wallet-watch.js', 'wallet.js',
    'trade.css', 'trade.js', 'trade-core.js', 'trade-link.js', 'trade-rpc.js', 'trade-wallet.js',
    'widgets.js',
):
    STATIC['/'+name]=(APP/name,'text/css' if name.endswith('css') else 'text/javascript')
STATIC['/leaf-study.json']=(APP/'leaf-study.json','application/json')
LANGUAGES=('en','de','fr','ko','es')
for lang in LANGUAGES:
    for area in ('book','guide','exchange','orders','bulletin','extras','leaf','compare','rewards','trade'):
        resource=area+'-'+lang+'.json'
        STATIC['/'+resource]=(APP/resource,'application/json')
    STATIC['/'+lang+'.json']=(WEB/(lang+'.json'),'application/json')
    STATIC['/hub-'+lang+'.json']=(APP/(lang+'.json'),'application/json')

LAB=re.compile(r'/api/(?:state|(?:manifest|content)/[0-9a-f]{32}/[0-9]{1,9}|record/[1-9][0-9]{0,11}|mine/[0-9]{1,8})')
NATIVE=re.compile(r'/native/(?:state/[01]|(?:invoice|proof)/[1-9][0-9]{0,11}|(?:sent|received|files)/[01]/[0-9]{1,8}|(?:manifest|content)/[a-f0-9]{32}/[0-9]{1,9})')
GNO_PAGE=re.compile(r'/r/demo/portleaf/v1(?::(?:(?:en|ko|fr|de|es)/?)?(?:functions|request/[1-9][0-9]{0,11}|wallet/g1[a-z0-9]{38}(?:/[0-9]{1,8})?|file/[0-9a-f]{32}/[0-9]{1,9})?)?')
NATIVE_ACTIONS=('/native/start','/native/document','/native/request','/native/pay','/native/cancel')
READER="default-src 'none'; style-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
TRADE_POLICY=("default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; "
              "connect-src 'self' https://rpc.gno.land; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'")
POLICY=("default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; media-src blob:; "
        "connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'")


def preferred_language(header):
    """Match supported base languages by quality, then by the browser's order."""
    best,weight='en',0
    for item in header[:2048].split(',')[:40]:
        match=re.fullmatch(r'([a-z]{2})(?:-[a-z0-9]{1,8})*(?:\s*;\s*q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?',
                           item.strip().lower(),re.ASCII)
        if match and match[1] in LANGUAGES:
            quality=float(match[2] or '1')
            if quality>weight:
                best,weight=match[1],quality
    return best


@lru_cache(maxsize=160)
def public_file(filename, modified, size, mime):
    # Only the fixed STATIC allowlist reaches here. Never cache user content,
    # per-visitor HTML, receipts, signed payloads or live prices.
    data=filename.read_bytes()
    if mime=='application/json':
        data=json.dumps(json.loads(data),ensure_ascii=False,separators=(',',':')).encode()
    return data


def asset_bytes(path):
    filename,mime=STATIC[path]
    info=filename.stat()
    return public_file(filename,info.st_mtime_ns,info.st_size,mime)


def dictionary_json(content):
    # Data inside a script element uses the HTML raw text parser, even
    # with a non-executable MIME type. Never allow a literal closing tag.
    return content.replace(b'<',b'\\u003c')


COMPRESSED=ROOT/'build'/'public-br'


@lru_cache(maxsize=160)
def compressed_asset(digest):
    """Only the content hash of a public asset can address an optional Brotli file."""
    try:
        data=(COMPRESSED/digest).read_bytes()
    except OSError:
        return None
    # Check the compressed bytes too. A partial copy must fall back to gzip.
    payload=data[32:]
    if payload and hashlib.sha256(payload).digest()==data[:32]:
        return payload
    return None


@lru_cache(maxsize=160)
def packed(data):
    return gzip.compress(data,compresslevel=9,mtime=0)


class Gateway(ThreadingHTTPServer):
    request_queue_size=60
    daemon_threads=True

    def handle_error(self, *args):
        # Never put user requests, cookies, payloads or provider URLs in server logs.
        pass

    def allow(self,caller,charge):
        now=time.monotonic()
        with self.guard:
            if len(self.clients)>512:
                self.clients={k:v for k,v in self.clients.items() if now-v[0]<60}
                if len(self.clients)>512 and caller not in self.clients:return False
            prev,units=self.clients.get(caller,(now,120))
            credit=min(120,units+max(0,now-prev)*1.25)
            allowed=credit>=charge
            self.clients[caller]=(now,credit-charge if allowed else credit)
            return allowed


class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(18)
        self.cookies_out=[]

    def reply(self,value,status=200,mime='application/json',asset=False,retry_after=None,language=None):
        data=value if isinstance(value,bytes) else json.dumps(value,ensure_ascii=False,separators=(',',':')).encode()
        if asset:
            # Cache only static, public code and fonts. A weak validator works
            # across compressed and uncompressed representations.
            digest=hashlib.sha256(data).hexdigest()
            tag='W/"'+digest+'"'
            if self.headers.get('If-None-Match')==tag:
                status=304
        self.send_response(status)
        if status==429:self.send_header('Retry-After','4')
        elif retry_after is not None:self.send_header('Retry-After',str(retry_after))
        encodable=self.command=='GET' and len(data)>480 and not mime.startswith(('font/','application/octet-stream'))
        if language:
            self.send_header('Content-Language',language)
            self.send_header('Vary','Accept-Encoding, Accept-Language, Cookie')
        elif encodable:self.send_header('Vary','Accept-Encoding')
        if status!=304 and encodable:
            encodings={v.strip().lower() for v in self.headers.get('Accept-Encoding','').split(',')}
            br=compressed_asset(digest) if asset and 'br' in encodings else None
            if br and len(br)<len(data):
                data=br
                self.send_header('Content-Encoding','br')
            elif 'gzip' in encodings:
                data=packed(data) if asset or language else gzip.compress(data,compresslevel=5,mtime=0)
                self.send_header('Content-Encoding','gzip')
        self.send_header('Content-Type',mime)
        download=self.path.partition('?')[0]
        if download in ('/Portleaf-offline.html','/Portleaf-Markets.html'):
            self.send_header('Content-Disposition','attachment; filename="'+download[1:]+'"')
        if status!=304:self.send_header('Content-Length',str(len(data)))
        policy=POLICY
        if mime.startswith('text/html'):
            if download.startswith('/r/'):policy=READER
            elif download=='/trade':policy=TRADE_POLICY
        self.send_header('Content-Security-Policy',policy)
        if asset:
            self.send_header('ETag',tag)
            self.send_header('Cache-Control','private, max-age=604800' if mime.startswith('font/') else 'private, no-cache')
        else:
            self.send_header('Cache-Control','no-store')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('X-Frame-Options','DENY')
        self.send_header('Permissions-Policy','camera=(),microphone=(),geolocation=()')
        for cookie in self.cookies_out:self.send_header('Set-Cookie',cookie)
        self.end_headers()
        if status!=304:self.wfile.write(data)

    def cookie(self,name):
        jar=SimpleCookie()
        jar.load(self.headers.get('Cookie',''))
        value=jar[name].value if name in jar else ''
        return value if re.fullmatch('[a-f0-9]{64}',value) else ''

    def setcookie(self,name,value,lifetime=None):
        text=name+'='+value+'; Path=/; HttpOnly; SameSite=Strict'
        if self.server.origin:text+='; Secure'
        if lifetime:text+='; Max-Age='+str(lifetime)
        self.cookies_out.append(text)

    def lab(self,path,raw,native=False,book=False):
        # No RPC proxy. Known methods and paths go to isolated workers only.
        port=self.server.journal if book else self.server.native if native else self.server.lab
        local='http://127.0.0.1:'+str(port)
        origin=local if native or book else (self.server.origin or local)
        headers={'Host':urlsplit(origin).netloc,'Origin':origin,
                 'X-Portleaf':'journal' if book else 'native' if native else 'dev','Content-Type':'application/json'}
        pool=book and path.startswith('/journal/leaf/')
        name=journal.POOL_COOKIE if pool else journal.COOKIE if book else 'leafdemo' if native else 'portdev'
        session=self.cookie(name)
        if session and not path.startswith('/r/'):headers['Cookie']=name+'='+session
        conn=HTTPConnection('127.0.0.1',port,timeout=160)
        try:
            conn.request(self.command,path,body=raw,headers=headers)
            response=conn.getresponse()
            blob=response.read(1024*1024+1)
            if len(blob)>1024*1024:raise Unavailable('limit')
            cookie=response.getheader('Set-Cookie','')
            sid=re.match(name+r'=([a-f0-9]{64});',cookie)
            start=path==('/journal/leaf/start' if pool else '/journal/start' if book else '/native/start' if native else '/api/start')
            refresh=path in (('/journal/leaf/state',) if pool else ('/journal/state/0','/journal/state/1','/journal/rewards/state/0','/journal/rewards/state/1') if book else ('/native/state/0','/native/state/1') if native else ('/api/state',))
            if sid and response.status==200 and (start or (refresh and session==sid[1])):
                lifetime=COOKIE_AGE if 'Max-Age='+str(COOKIE_AGE) in cookie.split('; ') else None
                self.setcookie(name,sid[1],lifetime)
            kind='application/json'
            if response.status==200:
                if path.startswith(('/api/content/','/native/content/')):kind='application/octet-stream'
                elif (native and GNO_PAGE.fullmatch(path)) or (book and journal.journal_reader.PAGE.fullmatch(path)):kind='text/html; charset=utf-8'
            return self.reply(blob,response.status,kind)
        finally:
            conn.close()

    def telegram(self,action,data):
        token=self.cookie('leafhub')
        if not token:
            token=secrets.token_hex(32)
            self.setcookie('leafhub',token,90*86400)
        caller=self.headers.get('Tailscale-User-Login','') if self.server.origin else ''
        sid=hashlib.sha256((token+'|'+caller).encode()).hexdigest()
        bot=self.server.alerts
        if action=='status':return bot.status(sid)
        if action=='pair':return bot.pair(sid,data.get('lang','en'))
        if action=='confirm':return bot.confirm(sid,data.get('pin'))
        if action=='options':return bot.configure(sid,data)
        if action=='unlink':return bot.unlink(sid)
        if action=='send':return bot.manual(sid,data)
        if action=='bill':
            def owner(ident):
                cookie=self.cookie('leafdemo')
                actor=data.get('actor')
                if not cookie or type(actor) is not int or actor not in (0,1):raise Invalid('wallet')
                state=native_query(self.server.native,'state/'+str(actor),cookie)
                invoice=native_query(self.server.native,'invoice/'+str(ident))
                if state.get('chain')!='dev' or state.get('realm')!='gno.land/r/demo/portleaf/v1' or \
                   not state.get('address') or state['address']!=invoice.get('recipient'):raise Invalid('wallet')
                return invoice
            return bot.follow(sid,data,owner)
        raise Invalid('path')

    def public(self,path,params):
        cache=self.server.snapshots
        if path=='/live/fiat':
            if params:raise Invalid('params')
            return live.timed(cache.get('fiat',markets.fiat,180,900,provider='coingecko'),300)
        if path=='/live/valuations':
            if params!={'chain':'main'}:raise Invalid('params')
            return dex.valuations(cache)
        if path=='/live/nodes':
            if params:raise Invalid('params')
            return cache.get('node-compare',nodes.compare,fresh=10,stale=30)
        if path=='/live/pulse':
            key=params.get('chain','main')
            chain.network(key)
            count=params.get('blocks','1440')
            if count not in ('240','1440'):raise Invalid('range')
            def pulse():
                result=self.server.rolling.get(key,int(count),live.analytics(live.latest(cache,key)))
                return self.server.activity.retain(key,int(count),result)
            return cache.get(('pulse',key,count),pulse,fresh=1.8,stale=180)
        if path in ('/live/head','/live/dex','/live/pair','/live/tape'):
            key=params.get('chain','main')
            chain.network(key)
            if path in ('/live/pair','/live/tape'):
                if set(params)-{'chain','pool'}:raise Invalid('params')
                if path=='/live/tape':
                    return self.server.dex.tape(key,params.get('pool'))
                row=self.server.dex.selected(key,params.get('pool'))
                def balances():
                    head=live.latest(cache,key)
                    if head.get('cachedStale') or not head.get('height'):raise Unavailable('stale')
                    return dex.reserves(key,row,head)
                per_pool=self.server.pool_cache(key,row['id'])
                return live.timed(per_pool.get('state',balances,fresh=3,stale=120))
            if path=='/live/head':
                if set(params)-{'chain'}:raise Invalid('params')
                return live.latest(cache,key)
            if set(params)-{'chain','version','layout','focus'}:raise Invalid('params')
            layout=params.get('layout','full')
            focus=params.get('focus')
            if layout not in ('full','open','board') or (focus is not None and not re.fullmatch('[0-9a-f]{16}',focus)):
                raise Invalid('params')
            if layout=='open':
                head=live.latest(cache,key)
                opening=self.server.dex.opening(key,head)
                if opening:
                    return live.timed(dict(opening,rpcHeight=head['height']))
            def trades():
                top=live.analytics(live.latest(cache,key))
                result=self.server.dex.read(key,top)
                return dict(result,indexOnly=bool(top.get('indexOnly')),rpcHeight=top['height'])
            current=live.timed(cache.get(('dex',key),trades,fresh=1.8,stale=240))
            if params.get('version')==current['version']:
                return {k:v for k,v in current.items() if k!='pairs'}
            return current if layout=='full' else dex.board(current,focus)
        if path=='/live/chart':
            if set(params)-{'currency','days'}:raise Invalid('params')
            iso,days=params.get('currency','usd'),params.get('days','1')
            if iso not in markets.CURRENCIES or days not in ('1','7'):raise Invalid('range')
            return cache.get(('chart',iso,days),lambda:markets.curve(iso,days),fresh=300,stale=900,provider='coingecko')
        if path=='/live/solana':
            if params:raise Invalid('params')
            return cache.get('gno-solana',bridge.snapshot,fresh=60,stale=180)
        if path=='/live/prices':
            if set(params)-{'chain'}:raise Invalid('params')
            return markets.board(cache,params.get('chain','main'))
        if path=='/live/news':
            if params:raise Invalid('params')
            return cache.get('news-summary',lambda:updates.feed(cache),fresh=90,stale=180)
        if path=='/live/chains':
            return cache.get('chains',signals.directory,fresh=1800,stale=3600)
        if path=='/live/lane':
            a=params.get('from')
            b=params.get('to')
            if a not in signals.CHAINS or b not in signals.CHAINS or a==b:raise Invalid('lane')
            return cache.get(('lane',a,b),lambda:signals.lane(a,b),fresh=180,stale=600)
        return None

    def private(self,path,body):
        key=body.get('chain')
        if path=='/live/detail':return self.server.activity.detail(body)
        if path=='/live/account':return chain.account(key,body.get('address'),times=body.get('times') is True)
        if path=='/live/history':
            if not body.get('before'):raise Invalid('cursor')
            return chain.activity(key,body.get('address'),before=body['before'],times=body.get('times') is True)
        if path=='/live/record':
            chain.network(key)
            if body.get('view')=='pool':
                return chain.receipt(key,body.get('hash'),execution_view=pool_orders.settlement)
            return chain.receipt(key,body.get('hash'))
        if path=='/live/wrapper':return chain.wrapper(key)
        if path=='/live/pool-quote':return pool_orders.quote(self.server.dex,body)
        if path=='/live/pool-funds' and not self.server.preview:return pool_orders.funds(self.server.dex,body)
        if path=='/live/quote':return markets.quote(key,body.get('asset'),body.get('amount'))
        if path=='/live/message':return signals.message(body.get('id'))
        if path.startswith('/live/alerts/'):return self.telegram(path[13:],body)
        return None

    def handle_request(self,write):
        origin=self.server.origin
        allowed={origin} if origin else {'http://'+n+':'+str(self.server.server_port) for n in ('localhost','127.0.0.1')}
        if self.headers.get('Host') not in {urlsplit(x).netloc for x in allowed}:
            return self.reply({'error':'host'},403)
        path,_,qs=self.path.partition('?')
        if len(self.path)>1024:raise Invalid('size')
        if self.server.legacy_pool and path.startswith('/journal/rewards/'):
            return self.reply({'error':'rewards_upgrade'},404)
        if self.server.preview and (path in ('/signer.js','/transfer-form.js') or path.startswith('/live/alerts/')):
            if not write and path=='/live/alerts/status':
                return self.reply({'ready':False,'linked':False,'bills':[]})
            return self.reply({'error':'missing'},404)
        if not write and path=='/Portleaf-Markets.html':
            return self.reply(market_download(),mime='text/html; charset=utf-8',asset=True)
        if not write and (path in STATIC or path=='/start'):
            filename,mime=STATIC['/' if path=='/start' else path]
            if not filename.is_file():return self.reply({'error':'missing'},404)
            if path in ('/','/start'):
                # Embed only the selected public dictionary. A preload plus
                # fetch can transfer it twice on WebKit.
                browser=preferred_language(self.headers.get('Accept-Language',''))
                chosen=next((v for k,v in parse_qsl(qs,keep_blank_values=True) if k=='lang'),'')
                saved=re.search(r'(?:^|;)\s*leaf_lang=([a-z]{2})(?:;|$)',self.headers.get('Cookie',''))
                lang=chosen if chosen in LANGUAGES else saved[1] if saved and saved[1] in LANGUAGES else browser
                if path=='/start':
                    return self.reply(start.render(lang),mime=mime,language=lang)
                content=asset_bytes(path).replace(b'__LANG__',lang.encode('ascii'))
                content=content.replace(b'__BROWSER__',browser.encode('ascii'))
                content=content.replace(b'value="'+lang.encode('ascii')+b'"',b'value="'+lang.encode('ascii')+b'" selected',1)
                content=content.replace(b'__MODE__',b'preview' if self.server.preview else b'private')
                if self.server.legacy_pool:
                    content=content.replace(b'data-site="hub"',b'data-site="hub" data-pool="v1"',1)
                content=content.replace(b'__DICTIONARY__',dictionary_json(asset_bytes('/hub-'+lang+'.json')))
                return self.reply(content,mime=mime,language=lang)
            return self.reply(asset_bytes(path),mime=mime,asset=not mime.startswith('text/html'))
        if self.headers.get('Sec-Fetch-Site')=='cross-site' and (write or not journal.journal_reader.PAGE.fullmatch(path)):
            return self.reply({'error':'origin'},403)
        demo=path in ('/api/files','/api/start','/api/swap') if write else LAB.fullmatch(path)
        native=path in NATIVE_ACTIONS if write else NATIVE.fullmatch(path) or GNO_PAGE.fullmatch(path)
        book=path in journal.WRITE if write else any(p.fullmatch(path) for p in journal.READ)
        if book and not self.server.journal:return self.reply({'error':'unavailable'},503)
        if not demo and not native and not book and not path.startswith('/live/'):
            return self.reply({'error':'missing'},404)
        if write:
            if self.headers.get('Origin') not in allowed or self.headers.get('X-Portleaf')!=('journal' if book else 'native' if native else 'dev' if demo else 'dashboard') or \
               self.headers.get_content_type()!='application/json' or qs or self.headers.get('Transfer-Encoding') or \
               len(self.headers.get_all('Content-Length',[]))!=1:
                return self.reply({'error':'origin'},403)
            try:n=int(self.headers.get('Content-Length','0'))
            except ValueError:raise Invalid('size') from None
            if not 0<n<=(352000 if demo or path=='/native/document' else 48000 if path=='/journal/save' else 12000 if path=='/journal/post' else 2048):raise Invalid('size')
            raw=self.rfile.read(n)
            try:
                params=json.loads(raw)
            except (ValueError,RecursionError):
                raise Invalid('format') from None
            if not isinstance(params,dict):raise Invalid('format')
        else:
            raw=None
            try:items=parse_qsl(qs,keep_blank_values=True,max_num_fields=5)
            except ValueError:raise Invalid('params') from None
            params=dict(items)
            if len(items)!=len(params):raise Invalid('params')
        caller=(self.headers.get('Tailscale-User-Login') if origin else None) or self.client_address[0]
        expensive=((native or book) and write) or path in ('/live/account','/live/history','/live/record','/live/quote','/live/pool-quote','/live/pool-funds','/live/wrapper','/live/message','/live/alerts/send','/live/alerts/bill','/live/alerts/pair')
        # Account/market reads must not exhaust the budget for fetching a paid bill.
        bucket='ledger' if demo or native or book else 'network'
        if not self.server.allow((bucket,caller),4 if expensive else 1):
            return self.reply({'error':'rate'},429)
        if not self.server.jobs.acquire(blocking=False):
            return self.reply({'error':'busy'},503)
        try:
            if book:return self.lab(path,raw,book=True)
            if native:return self.lab(path,raw,True)
            if demo:return self.lab(path,raw)
            value=self.private(path,params) if write else self.public(path,params)
            if value is None:return self.reply({'error':'missing'},404)
            return self.reply(value)
        finally:
            self.server.jobs.release()

    def respond(self,write):
        try:self.handle_request(write)
        except (BrokenPipeError,ConnectionResetError):pass
        except Invalid as exc:self.reply({'error':str(exc)},400)
        except RetryLater as exc:
            self.reply({'error':'unavailable'},503,retry_after=exc.delay)
        except Unavailable as exc:
            safe=str(exc) if str(exc) in ('missing','mismatch','bot_offline','stale','quote') else 'unavailable'
            self.reply({'error':safe},503)
        except Exception:self.reply({'error':'unavailable'},503)

    def do_GET(self):
        self.respond(False)

    def do_POST(self):
        self.respond(True)


def native_query(port,path,cookie=None):
    if not re.fullmatch('state/[01]|invoice/[1-9][0-9]{0,11}',path):raise Invalid('request')
    headers={'Origin':'http://127.0.0.1:'+str(port),'X-Portleaf':'native'}
    if cookie:
        if not re.fullmatch('[0-9a-f]{64}',cookie):raise Invalid('wallet')
        headers['Cookie']='leafdemo='+cookie
    conn=HTTPConnection('127.0.0.1',port,timeout=8)
    try:
        conn.request('GET','/native/'+path,headers=headers)
        response=conn.getresponse()
        if response.status!=200:raise Unavailable('missing')
        data=json.loads(response.read(65536))
        if type(data) is not dict:raise Unavailable('missing')
        return data
    except OSError:
        raise Unavailable('missing') from None
    finally:conn.close()


def native_receipt(port,ident,reference):
    if type(ident) is not int or not 1<=ident<10**12 or not isinstance(reference,str) or not re.fullmatch('[0-9a-f]{64}',reference):
        raise Invalid('request')
    origin='http://127.0.0.1:'+str(port)
    conn=HTTPConnection('127.0.0.1',port,timeout=12)
    try:
        conn.request('GET','/native/proof/'+str(ident),headers={'Origin':origin,'X-Portleaf':'native'})
        response=conn.getresponse()
        if response.status!=200:raise Unavailable('missing')
        record=json.loads(response.read(8192))
        p=record['invoice']
        if record['network']!='dev' or record['realm']!='gno.land/r/demo/portleaf/v1' or p['status']!='paid' or \
              p['id']!=ident or p['reference']!=reference or record['height']!=p['height']:
            raise Unavailable('mismatch')
        return {'height':p['height'],'app':record['realm'],'chain':'dev','action':'Pay','ok':True,
                'coins':p['ugnot']+'ugnot','hash':chain.txhash(record['hash'])}
    finally:
        conn.close()


def make_gateway(port=8188,lab_port=8186,storage=None,origin='',credential=None,native_port=8189,journal_port=None,preview=False):
    if not storage:raise ValueError('Private state directory required')
    if origin and (not re.fullmatch(r'https://[A-Za-z0-9.-]+(?::[0-9]{1,5})?',origin)):
        raise ValueError('Invalid origin')
    Path(storage).mkdir(exist_ok=True,parents=True,mode=0o700)
    http=Gateway(('127.0.0.1',port),Handler)
    http.origin=origin
    http.lab=lab_port
    http.native=native_port
    http.journal=journal_port
    http.preview=preview or origin=='https://portleaf-demo.invalid'
    # Older persistent ledgers keep their own issued supply and receipt format.
    http.legacy_pool=(ROOT/'LEAF_V1').is_file()
    http.clients={}
    http.guard=threading.Lock()
    http.jobs=threading.BoundedSemaphore(24)
    http.snapshots=Snapshots()
    http.activity=activity.Activity()
    http.rolling=live.Rolling()
    http.dex=dex.Markets(discover=True)
    http.pool_cache=lru_cache(maxsize=64)(lambda network,pool:Snapshots())
    http.alerts=alerts.Alerts(storage)
    http.alerts.bridge_source=lambda:http.snapshots.get('gno-solana',bridge.snapshot,fresh=60,stale=180)
    http.alerts.dev_receipt=lambda ident,ref:native_receipt(native_port,ident,ref)
    http.alerts.dev_invoice=lambda ident:native_query(native_port,'invoice/'+str(ident))
    if not http.preview:
        http.alerts.start(credential)
    return http


if __name__=='__main__':
    os.umask(0o077)
    def stop(*_):raise KeyboardInterrupt
    signal.signal(signal.SIGTERM,stop)
    directory=os.environ.get('CREDENTIALS_DIRECTORY')
    service=make_gateway(int(os.environ.get('HUB_PORT','8188')),int(os.environ.get('LAB_PORT','8186')),
                       os.environ.get('STATE_DIRECTORY') or str(Path.home()/'.local/state/portleaf'),
                       os.environ.get('PORT_ORIGIN',''),Path(directory)/'bot-token' if directory else None,
                       native_port=int(os.environ.get('NATIVE_PORT','8189')),
                       journal_port=int(os.environ.get('JOURNAL_PORT','8193')),
                       preview=os.environ.get('PORTLEAF_PREVIEW')=='1')
    try:
        service.daemon_threads=False
        notify_ready()
        print('Portleaf dashboard · 127.0.0.1:'+str(service.server_port),flush=True)
        service.serve_forever()
    except KeyboardInterrupt:pass
    finally:
        service.server_close()
        service.alerts.close()
