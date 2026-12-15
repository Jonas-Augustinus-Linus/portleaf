"""Script-free HTML reader over the same journal and compact forum views."""
import base64
from datetime import datetime, timezone
from functools import lru_cache
from html import escape
import json
from pathlib import Path
import re

ROOT = '/r/demo/portleaf/journal'
PAGE = re.compile(re.escape(ROOT) + r'(?::(en|ko|fr|de|es)(?:/(boards|topics/(?:general|help|builders|markets|governance)/[0-9]{1,12}|thread/[1-9][0-9]{0,11}/[0-9]{1,7}))?)?')


@lru_cache(maxsize=5)
def words(lang):
    folder = Path(__file__).resolve().parent / 'dashboard'
    data = {}
    for filename in (lang+'.json','book-'+lang+'.json'):
        data.update(json.loads((folder / filename).read_text(encoding='utf-8')))
    return {k:escape(v) for k,v in data.items()}


def stamp(row):
    at = datetime.fromtimestamp(row['time'],timezone.utc).strftime('%Y-%m-%d %H:%M UTC')
    return f'<time>{at}</time> · #{int(row["height"])}'


def page(node, route):
    lang, path = route[1] or 'en', route[2] or 'boards'
    text = words(lang)
    base = ROOT+':'+lang+'/'
    info = node.forum(path)
    app = '/?lite=1&amp;lang='+lang+'#forum'
    title = text['fIndex']
    content, pages = [], []
    sub = path.split('/')
    if path == 'boards':
        for row in info['boards']:
            board = row['board']
            url = base+'topics/'+escape(board)+'/0'
            last = stamp(row['latest']) if row['latest'] else text['fQuiet']
            content.append(f'<section><h2><a href="{url}">{text["f_"+board]}</a></h2>'
                           f'<p>{text["fDesc_"+board]}</p><small>{row["topics"]} {text["fTopics"]} · '
                           f'{row["posts"]} {text["fPosts"]} · {last}</small></section>')
    elif sub[0]=='topics':
        board = sub[1]
        title = text['f_'+board]
        app += '/'+board
        if not info['topics']:
            content.append('<p>'+text['fQuiet']+'</p>')
        for item in info['topics']:
            row = item['first']
            url = base+'thread/'+str(int(row['id']))+'/0'
            content.append(f'<section><h2><a href="{url}" dir="auto">{escape(row["title"])}</a></h2>'
                           f'<small>{item["count"]-1} {text["fReplies"]} · {stamp(item["latest"])}</small></section>')
        if sub[2]!='0':
            pages.append(f'<a href="{base}topics/{board}/0">{text["fRecent"]}</a>')
        if info['next']:
            pages.append(f'<a href="{base}topics/{board}/{int(info["next"])}">{text["nOlder"]}</a>')
    else:
        topic, offset = int(sub[1]), int(sub[2])
        first = info['rows'][0]['entry']
        title = escape(first['title'])
        board = first['board']
        app += f'/topic/{topic}/{offset}'
        pages.append(f'<a href="{base}topics/{escape(board)}/0">{text["f_"+board]}</a>')
        for i,item in enumerate(info['rows']):
            row = item['entry']
            # node.forum checks size and digest first. Keep user data in escaped text nodes.
            body = base64.b64decode(item['content'],validate=True).decode('utf-8')
            url = '/?lite=1&amp;lang='+lang+'#record/'+str(int(row['id']))
            content.append(f'<article><h2>#{offset*8+i+1}</h2><p>{stamp(row)}<br>'
                           f'<bdi>{escape(row["owner"])}</bdi></p><div dir="auto" class="message">{escape(body)}</div>'
                           f'<p><a href="{url}">{text["fProof"]}</a></p>'
                           f'<code>SHA-256 {escape(row["digest"])}</code></article>')
        if offset:
            pages.append(f'<a href="{base}thread/{topic}/{offset-1}">{text["fPrevious"]}</a>')
        if info['more']:
            pages.append(f'<a href="{base}thread/{topic}/{offset+1}">{text["fNext"]}</a>')
    return (f'<!doctype html><html lang="{lang}"><meta charset="utf-8">'
            '<meta name="viewport" content="width=device-width,initial-scale=1">'
            '<meta name="robots" content="noindex,nofollow,noarchive">'
            f'<title>{title} · Portleaf</title><link rel="stylesheet" href="/native.css"><body>'
            f'<nav><a href="{base}boards">Portleaf · {text["forum"]}</a><a href="{app}">{text["fInApp"]}</a></nav>'
            f'<main><h1 dir="auto">{title}</h1><p>Gno dev · {text["fReaderNote"]}</p>'
            + ''.join(content) + '</main><footer>'+' · '.join(pages)
            + '<p>gno.land/r/demo/portleaf/journal · gno.land/r/demo/portleaf/forum</p></footer></body></html>').encode('utf-8')
