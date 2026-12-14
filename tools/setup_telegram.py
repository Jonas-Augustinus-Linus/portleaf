"""One-use local setup for a new, dedicated Portleaf Telegram bot. Never log the token."""
import argparse
import hmac
import getpass
import sys
import warnings
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import re
import secrets
import subprocess
import time
import urllib.request
import urllib.error

# User enters the bot credential in a local password input. The URL fragment holds only a
# short-lived setup capability. SSH controls the destination and writes an encrypted credential.
INSTALL = """set -eu
umask 077
test "$(id -u)" = 0
dir=/etc/portleaf
test ! -L "$dir"
install -d -m 700 -o root -g root "$dir"
test ! -e "$dir/telegram.cred" || exit 42
stage=$(mktemp -d "$dir/setup.XXXXXXXX")
trap 'rm -f "$stage/token.cred"; rmdir "$stage"' EXIT
systemd-creds encrypt --with-key=host --name=bot-token - "$stage/token.cred"
test -s "$stage/token.cred"
ln "$stage/token.cred" "$dir/telegram.cred"
for unit in /etc/systemd/system/portleaf-hub.service /run/systemd/system/portleaf-hub.service; do
    if [ -f "$unit" ] && grep -Fxq '# Portleaf private dashboard' "$unit"; then
        /usr/local/lib/portleaf/load-bot || exit 43
        break
    fi
done
"""

HTML="""<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Portleaf · Telegram</title>
<style>body{font:16px/1.6 system-ui,sans-serif;margin:0;background:#f3f6fa;color:#142b43}
main{max-width:500px;margin:8vh auto;background:white;padding:30px;border:1px solid #ced8e3;border-radius:16px}
h1{font-size:24px}small,a{color:#265fae}p{color:#526983}b{color:#087866}input,button{box-sizing:border-box;width:100%;padding:14px;border-radius:8px;font:inherit}
input{border:1px solid #a2b5ce;margin:10px 0 14px}button{background:#1558d8;color:white;border:none;cursor:pointer}button:disabled{opacity:.5}
#result{color:#0a614f}aside{font-size:14px;margin:20px 0}</style>
<main><b>Portleaf</b><h1>전용 텔레그램 봇 연결</h1>
<p>텔레그램 공식 <a href="https://t.me/BotFather" rel="noreferrer" target="_blank">@BotFather</a>에 <code>/newbot</code>을 보내 새 봇을 만든 뒤, 받은 Bot API 토큰을 여기에 입력하세요.</p>
<aside>이 컴퓨터의 일회용 설정 화면입니다. Telegram에서 봇을 확인한 후 SSH로 연결된 서버에 암호화해 보관합니다. 개발용 지갑과 별개입니다. 개인 키나 복구 문구는 입력하지 마세요.</aside>
<div id="entry"><label for="token">새 봇의 API 토큰</label><input id="token" type="password" autocomplete="new-password" autocapitalize="off" maxlength="130" spellcheck="false">
<button id="submit" disabled>봇 확인 및 암호화 저장</button></div>
<p id="result" role="status"></p><small>저장 후 Portleaf의 알림 화면에서 내 텔레그램 계정과 연결하세요. 입력한 토큰은 다시 표시하지 않습니다.</small></main>
<script nonce="NONCE">
const code=location.hash.slice(1)
history.replaceState(null,'',location.pathname)
const button=document.getElementById('submit'),token=document.getElementById('token'),statusLine=document.getElementById('result')
if(!code)statusLine.textContent='유효한 설정 링크를 열어주세요.'
button.disabled=!code
button.onclick=async()=>{
 button.disabled=true
 statusLine.textContent='확인하는 중입니다.'
 const body=JSON.stringify({value:token.value.trim()})
 token.value=''
 try{
  const r=await fetch('/configure',{method:'POST',cache:'no-store',credentials:'omit',headers:{'X-Portleaf-Key':code,'Content-Type':'application/json'},body})
  const d=await r.json()
  if(r.ok){
    document.getElementById('entry').hidden=true
    statusLine.textContent='@'+d.bot+' 저장 완료. 이 창을 닫아도 됩니다.'
    return
  }
  statusLine.textContent=({invalid:'토큰을 다시 확인하세요.',existing:'기존 설정이 있어 덮어쓰지 않았습니다.',webhook:'기존 웹훅이 연결된 봇입니다. 전용 봇을 사용하세요.',stored:'암호화 저장은 완료했습니다. 서버에서 서비스 연결 상태를 확인하세요. 토큰을 다시 입력하지 마세요.',denied:'설정 링크가 만료됐습니다.'})[d.error]||'서버 연결을 확인한 뒤 다시 시도하세요.'
 }catch{statusLine.textContent='설정 서버에 연결할 수 없습니다.'}
 button.disabled=false
}
</script></html>"""


class SetupError(Exception):
    pass


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args):
        return None


def api(token, action):
    if action not in ('getMe','getWebhookInfo'):
        raise SetupError('invalid')
    client=urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect)
    try:
        with client.open('https://api.telegram.org/bot'+token+'/'+action,b'{}',timeout=10) as res:
            payload=json.loads(res.read(100000))
            if payload.get('ok') is not True:
                raise SetupError('invalid')
            return payload['result']
    except urllib.error.HTTPError as error:
        error.close()
        raise SetupError('invalid' if error.code in (400,401,404) else 'connect') from None
    except Exception:
        raise SetupError('connect') from None


def store(target, token):
    try:
        result=subprocess.run(['ssh','-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes',
                    '-o','ConnectTimeout=8',target,INSTALL],input=token.encode(),
                    stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=30)
    except (OSError,subprocess.SubprocessError):
        raise SetupError('connect') from None
    if result.returncode!=0:
        raise SetupError({42:'existing',43:'stored'}.get(result.returncode,'connect'))


def configure(target, token):
    if not isinstance(token,str) or not re.fullmatch(r'[0-9]{6,15}:[a-zA-Z0-9_-]{30,100}',token):
        raise SetupError('invalid')
    user=api(token,'getMe')
    if user.get('is_bot') is not True or not re.fullmatch(r'[a-zA-Z0-9_]{5,32}',user.get('username','')):
        raise SetupError('invalid')
    if api(token,'getWebhookInfo').get('url'):
        raise SetupError('webhook')
    store(target,token)
    return user['username']


class Setup(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def send(self,code,body,nonce=None):
        self.send_response(code)
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Type','text/html; charset=utf-8' if nonce else 'application/json')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; "
                         "connect-src 'self'; style-src 'unsafe-inline'; script-src 'nonce-"+str(nonce)+"'")
        data=body.encode() if nonce else json.dumps(body).encode()
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.headers.get('Host')!=self.server.host or self.path!='/':
            return self.send(404,{})
        nonce=secrets.token_urlsafe(18)
        self.send(200,HTML.replace('NONCE',nonce),nonce)

    def do_POST(self):
        server=self.server
        if self.path!='/configure' or self.headers.get('Host')!=server.host or \
           self.headers.get('Origin')!=server.origin or self.headers.get_content_type()!='application/json' or \
           server.done or time.monotonic()>=server.until or not hmac.compare_digest(
           self.headers.get('X-Portleaf-Key','').encode(),server.secret.encode()):
            return self.send(403,{'error':'denied'})
        try:
            n=int(self.headers.get('Content-Length','0'))
            if not 1<=n<=512:
                raise ValueError
            value=json.loads(self.rfile.read(n)).get('value')
            if not isinstance(value,str) or not re.fullmatch(r'[0-9]{6,15}:[a-zA-Z0-9_\-]{30,100}',value):
                raise ValueError
        except (ValueError,AttributeError):
            return self.send(400,{'error':'invalid'})
        try:
            name=server.configure(value)
        except SetupError as e:
            return self.send(409,{'error':str(e)})
        except Exception:
            return self.send(503,{'error':'connect'})
        server.done=True
        server.secret=''
        self.send(200,{'bot':name})


class Local(HTTPServer):
    def get_request(self):
        sock,addr=super().get_request()
        sock.settimeout(6)
        return sock,addr

    def handle_error(self,*args):
        pass


def local_server(callback, lifetime=7200):
    server=Local(('127.0.0.1',0),Setup)
    server.configure=callback
    server.host='127.0.0.1:'+str(server.server_port)
    server.origin='http://'+server.host
    server.secret=secrets.token_urlsafe(32)
    server.until=time.monotonic()+lifetime
    server.timeout=1
    server.done=False
    return server


def terminal(target):
    if not sys.stdin.isatty():
        raise SystemExit('A local interactive terminal is required.')
    with warnings.catch_warnings():
        warnings.simplefilter('error',getpass.GetPassWarning)
        try:
            token=getpass.getpass('Portleaf · 전용 봇 토큰 (화면에 표시되지 않음) > ').strip()
            name=configure(target,token)
        except (EOFError,KeyboardInterrupt,getpass.GetPassWarning):
            raise SystemExit('입력을 취소했습니다.') from None
        except SetupError as e:
            message={'invalid':'전용 봇 토큰을 확인하세요.', 'webhook':'웹훅이 연결된 기존 봇은 사용할 수 없습니다.',
                     'existing':'이미 설정되어 있습니다. 기존 토큰을 유지합니다.',
                     'stored':'암호화 저장 후 연결 확인에 실패했습니다. 토큰을 다시 입력하지 마세요.'}
            raise SystemExit(message.get(str(e),'연결에 실패했습니다. 설정 상태를 확인하세요.')) from None
        finally:
            token=None
    print('@'+name+' · 저장 완료. Portleaf 알림에서 개인 채팅을 연결하세요.')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--target',required=True,help='Dedicated SSH deployment target')
    parser.add_argument('--terminal',action='store_true',help='Hidden input on a local interactive terminal')
    params=parser.parse_args()
    if not re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9._@-]{1,140}',params.target):
        parser.error('Invalid SSH target')
    if params.terminal:
        terminal(params.target)
        sys.exit(0)
    with local_server(lambda token:configure(params.target,token)) as server:
        print(server.origin+'/#'+server.secret,flush=True)
        while time.monotonic()<server.until and not server.done:
            server.handle_request()
        print('Credential saved' if server.done else 'Expired without saving',flush=True)
