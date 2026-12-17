#!/usr/bin/env python3
"""Exercise test transfers, media and immutable threads across real process and disk restarts."""
import base64
import concurrent.futures
import contextlib
import hashlib
import http.cookiejar
import json
import os
from pathlib import Path
import secrets
import signal
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from durable import COOKIE_AGE
from gateway import make_gateway
from ledger_admin import fresh, restore, verify_live
from tools.check_storage import check, request, worker


@contextlib.contextmanager
def boot(root):
    with worker(root, False, journal=True) as (process, port):
        gateway = make_gateway(0, 1, root / 'hub', native_port=1, journal_port=port, preview=True)
        thread = threading.Thread(target=gateway.serve_forever, daemon=True)
        thread.start()
        try:
            url = 'http://127.0.0.1:'+str(gateway.server_port)
            for _ in range(240):
                check(process.poll() is None, 'journal worker stopped')
                try:
                    if request(url, '/journal/head')['persistent']:
                        break
                except (KeyError, OSError):
                    pass
                time.sleep(.25)
            else:
                raise RuntimeError('not ready')
            yield url, process
        finally:
            gateway.shutdown()
            gateway.server_close()
            gateway.alerts.close()
            thread.join()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def execute(root):
    secret = (secrets.token_hex(32)+'\n').encode()
    (root/'credential').mkdir(mode=0o700)
    (root/'credential/ledger-key').write_bytes(secret)
    fresh(root, 'journal', secret)
    jar = http.cookiejar.CookieJar()
    client = urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPCookieProcessor(jar))

    def call(path, payload=None):
        return request(url,'/journal/'+path, payload, client=client)

    def base(i):
        s = call('state/'+str(i))
        return {'actor':i, 'address':s['address'], 'nonce':s['nonce']}

    def post(i, index, board, text, title=''):
        request = f'estimate/{board}/{index}/{len(title.encode())}/{len(text.encode())}'
        quote = call(request)
        proof = call('post',dict(base(i), board=board, topic=index, text=text, title=title,
                                 digest=sha(text.encode()), estimate=quote))
        check(int(proof['gasFee'])==quote['fee'] and int(proof['maxDeposit'])==quote['cap']
              and 0<int(proof['locked'])<=quote['cap'], 'reviewed amount exceeded')
        return proof

    def transfer_once():
        try:
            return call('send',payment)
        except urllib.error.HTTPError as err:
            if err.code != 409:
                raise
            err.close()
            return None

    with boot(root) as (url, proc):
        for route, expected in [('leaf/state', 'missing'), ('rewards/state/0', 'rewards_off')]:
            try:
                call(route)
            except urllib.error.HTTPError as err:
                with err:
                    check(err.code == 409 and json.load(err)['error'] == expected, 'unexpected pool response')
            else:
                raise AssertionError('ordinary journal init must not choose a LEAF pool')
        check(not jar and not call('state/0')['active'], 'read created wallet')
        print('PASS ordinary journal init and reads leave both pools absent', flush=True)
        a,b = call('start',{})['users']
        check(call('start',{})['users']==[a,b],'wallet changed')
        check(len(jar)==1 and next(iter(jar)).expires > time.time()+COOKIE_AGE-120,'wallet cookie')
        payment = dict(base(0),to=b,amount='1002345')
        with concurrent.futures.ThreadPoolExecutor(2) as pool:
            sent = list(pool.map(lambda _:transfer_once(), range(2)))
        check(sent.count(None)==1,'duplicate transfer')
        receipt = next(r for r in sent if r)
        check(call('state/1')['balance']=='101002345','credit')
        media = (ROOT/'examples/Studio.webp').read_bytes()
        photo = dict(base(0), title='항구 사진', kind='file', mime='image/webp',
                     content=base64.b64encode(media).decode(),digest=sha(media))
        item = call('save',photo)
        check(call('save',photo).get('duplicate') is True,'duplicate save')
        large = secrets.token_bytes(32768)
        big = call('save',dict(base(0),title='테'*42,kind='file',mime='application/octet-stream',
                   content=base64.b64encode(large).decode(),digest=sha(large)))
        check(big['entry']['size']==32768 and int(big['locked'])<=3876800,'maximum bytes')
        initial = post(0,0,'help','가'*1365+'!','첫 질문')
        topic = initial['entry']['topic']
        newer = post(0,0,'help','두 번째 글','A second question')
        replies = [post(1, topic, 'help', 'Reply '+str(i)+' <p> & "good"') for i in range(8)]
        check(call('topics/help/0')['topics'][0]['first']==initial['entry'],'reply order')
        check(call('thread/'+str(topic)+'/1')['rows'][0]['entry']==replies[-1]['entry'],'second page')
        check(call('history/0/0')['rows'][0]['id']==newer['entry']['id'],'author history')
        print('PASS preview wallet, nonce race, photo, 32 KiB, 4,096 bytes, 2 topics and 8 replies',flush=True)
        values = [receipt,item,big,initial,newer]+replies
        # Simulate power loss only in this throw-away test process group.
        os.killpg(proc.pid,signal.SIGKILL)
        proc.wait(15)
    cookie = next(iter(jar)).value
    check(cookie.encode() not in (root/'live/ledger.sqlite').read_bytes(),'plaintext session token')

    def verify():
        check(call('state/0')['users']==[a,b],'session')
        check(call('state/0')['balance']=='98997655' and call('state/1')['balance']=='101002345','balances')
        check(call('boards')['boards'][1]['posts']==10,'post count')
        check(call('thread/'+str(topic)+'/0')['rows'][0]['entry']==initial['entry'],'original changed')
        for proof in values:
            check(call('entry/'+str(proof['entry']['id']))==proof,'proof changed')
        check(base64.b64decode(item['content'])==media,'media')

    with boot(root) as (url, _):
        verify()
        print('PASS journal credentials, balances, media and thread after hard stop',flush=True)
    check(verify_live(root/'live','journal',secret)['files']==12,'snapshot count')
    name = sorted(x.name for x in (root/'snapshots').iterdir() if x.is_dir())[-1]
    (root/'live').rename(root/'previous')
    restore(root,'journal',secret,name)
    with boot(root) as (url, _):
        verify()
        check(post(1, topic, 'help', 'After recovery')['entry']['id']==len(values)+1,'recovered writer')
        print('PASS cold journal restore, all proofs compared, further reply confirmed',flush=True)


if __name__ == '__main__':
    os.umask(0o077)
    for key in ('STATE_DIRECTORY','CREDENTIALS_DIRECTORY','PORT_ORIGIN'):
        os.environ.pop(key,None)
    with tempfile.TemporaryDirectory(prefix='portleaf-journal-') as directory:
        execute(Path(directory))
