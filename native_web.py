"""Compact, script-free shell for the gnoweb-rendered body on our private dev chain."""
from html import escape
from html.parser import HTMLParser
from http.client import HTTPConnection
import re
from urllib.parse import parse_qsl, urlencode

from port import Problem

ROOT = "/r/demo/portleaf/v1"
PAGE = re.compile(re.escape(ROOT)+r'(?::(?:(?:en|ko|fr|de|es)/?)?(?:functions|request/[1-9][0-9]{0,11}|wallet/g1[a-z0-9]{38}(?:/[0-9]{1,8})?|file/[0-9a-f]{32}/[0-9]{1,9})?)?')
DESK = {"en":"Payment desk","ko":"결제 요청","de":"Zahlungen","fr":"Paiements","es":"Pagos"}


def safe_link(target,lang):
    if PAGE.fullmatch(target):
        return target
    # Only navigate to a review screen. No URL triggers a write.
    if target==ROOT+'$help':return ROOT+':'+lang+'/functions'
    if not target.startswith(ROOT+'$help'):
        return None
    q=dict(parse_qsl(target.partition('&')[2],max_num_fields=8))
    params={'lang':lang}
    if q.get('func') in ('Pay','WithdrawRequest') and re.fullmatch(r'[1-9][0-9]{0,11}',q.get('id','')):
        params['bill']=q["id"]
        if re.fullmatch('[0-9a-f]{64}',q.get('fingerprint','')):
            params["ref"]=q["fingerprint"]
    elif q.get('func')=='Request' and re.fullmatch('[a-f0-9]{32}',q.get('file','')) and re.fullmatch('[1-9][0-9]{0,8}',q.get('version','')):
        params.update(doc=q['file'],rev=q['version'])
    elif q.get('func') in ('Note','Save'):
        params["compose"]=q['func'].lower()
    return '/?'+urlencode(params)+'#native'


class Body(HTMLParser):
    """Keep the Gno realm's rendered semantics. Strip node controls, styles and scripts."""
    allowed={'h1','h2','h3','h4','p','code','pre','strong','em','ul','li','ol','hr','br','blockquote'}

    def __init__(self,lang):
        super().__init__(convert_charrefs=True)
        self.lang=lang
        self.started=False
        self.complete=False
        self.output=[]
        self.anchor=False

    def handle_starttag(self,tag,attrs):
        if not self.started:
            if not self.complete and tag=='md-renderer' and dict(attrs).get('id')=='main-content':
                self.started=True
            return
        if tag in self.allowed:
            self.output.append('<'+tag+'>')
        elif tag=='a':
            href=safe_link(dict(attrs).get('href',''),self.lang)
            if href and not self.anchor:
                self.anchor=True
                self.output.append('<a href="'+escape(href,quote=True)+'">')

    def handle_data(self,text):
        if self.started:self.output.append(escape(text))

    def handle_endtag(self,tag):
        if not self.started:return
        if tag=='md-renderer':
            self.started=False
            self.complete=True
        elif tag in self.allowed and tag not in ('br','hr'):
            self.output.append('</'+tag+'>')
        elif tag=='a' and self.anchor:
            self.output.append('</a>')
            self.anchor=False


def page(port,path):
    if not PAGE.fullmatch(path):
        raise Problem("path")
    lang=path.partition(':')[2].split('/')[0]
    if lang not in DESK:lang="en"
    con=HTTPConnection("127.0.0.1",port,timeout=9)
    try:
        con.request("GET",path)
        response=con.getresponse()
        if response.status!=200:
            raise Problem("node")
        body=response.read(260001)
        if len(body)>260000:raise Problem("size")
        reader=Body(lang)
        reader.feed(body.decode())
        reader.close()
        if not reader.complete or not reader.output:raise Problem("read")
    finally:
        con.close()
    prefix='<!doctype html><html lang="'+lang+'"><meta charset="utf-8"><title>Portleaf · Gnoweb</title>'
    prefix+='<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">'
    prefix+='<link rel="stylesheet" href="/native.css"><body><nav><b>Gnoweb · dev</b><a href="/?lang='+lang+'#native">'+DESK[lang]+' ↗</a></nav><main>'
    return (prefix+''.join(reader.output)+'</main><footer>'+ROOT+'</footer></body></html>').encode()
