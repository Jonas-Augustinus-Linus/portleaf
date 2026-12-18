"""Small public Gno feeds. No user URL, HTML, wallet ID, RSS links or remote media are forwarded."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import re
import time
import unicodedata
from xml.etree import ElementTree

from . import chain
from .transport import Unavailable, fetch, fetch_bytes

PROJECT = 'https://github.com/gnolang/gno'
API = 'https://api.github.com/repos/gnolang/gno'
STATUS = 'https://status.gno.land'
UPGRADES = 'https://raw.githubusercontent.com/gnolang/gno/master/misc/deployments/mainnet.gno.land/upgrades.json'
CHANNEL = 'UCHlHaup7HEDQFQrb1goxAkg'
BLOG = 'gno.land/r/gnoland/blog'
DAO = 'gno.land/r/gov/dao'
VERSION = re.compile(r'v[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}(?:[-.][A-Za-z0-9]{1,12}){0,3}')
MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split()
ERRORS = (Unavailable, KeyError, ValueError, TypeError, AttributeError, IndexError, ArithmeticError, OSError)


def clean(text):
    if type(text) is not str or not 1 <= len(text) <= 800:
        return ''
    # Keep plain Unicode titles only. Suppress bidi overrides and provider markup.
    text = ''.join(c for c in text if unicodedata.category(c)[0] != 'C')
    text = ' '.join(text.replace(r'\_', '_').split())
    if '<' in text or '>' in text:
        return ''
    return text if len(text) <= 150 else text[:147]+'…'


def stamp(date):
    if type(date) is not str or len(date)>48:
        return None
    try:
        return chain.moment(date)
    except ERRORS:
        return None


def items(rows, *, ordered=False, **metadata):
    seen, result = set(), []
    for row in rows:
        if not row['title'] or row['url'] in seen:
            continue
        if not ordered and not row.get('time'):
            continue
        seen.add(row['url'])
        result.append(row)
    if not result and not metadata:
        raise Unavailable('empty')
    if not ordered:
        result.sort(key=lambda row: row['time'], reverse=True)
    return {'items': result[:5], **metadata}


def releases():
    data = fetch(API+'/releases?per_page=5', limit=750000, timeout=5)
    rows = []
    for row in data:
        v = row['tag_name']
        if row['draft'] is not False or type(row['prerelease']) is not bool or not VERSION.fullmatch(v):
            continue
        rows.append({'title': v, 'url': PROJECT+'/releases/tag/'+v, 'time': stamp(row['published_at']),
                     'state': 'preview' if row['prerelease'] else 'release'})
    return items(rows)


def development():
    data = fetch(API+'/commits?per_page=5', limit=450000, timeout=5)
    rows = []
    for item in data:
        sha, commit = item['sha'], item['commit']
        if re.fullmatch('[0-9a-f]{40}', sha):
            rows.append({'title': clean(commit['message'].partition('\n')[0]), 'url': PROJECT+'/commit/'+sha,
                         'time': stamp(commit['committer']['date'])})
    return items(rows)


def upgrades():
    data = fetch(UPGRADES, timeout=5, limit=150000)
    if data['chain_id'] != 'gnoland-1' or data['schema_version'] != 1:
        raise Unavailable('chain')
    rows = []
    for row in reversed(data['upgrades']):
        v = row['version']
        if row['kind'] not in ('genesis', 'rolling', 'upgrade') or not VERSION.fullmatch(v):
            continue
        rows.append({'title': v, 'url': PROJECT+'/releases/tag/'+v,
                     'time': stamp(row.get('halt_time')), 'state': row['kind']})
    return items(rows, ordered=True)


def status():
    data = fetch(STATUS+'/index.json', timeout=5, limit=200000)
    page = data['data']
    if page['type'] != 'status_page' or page['attributes']['company_name'].lower() != 'gno.land':
        raise Unavailable('status')
    state = page['attributes']['aggregate_state']
    if not isinstance(state, str) or not re.fullmatch(r'[a-z_]{2,40}', state):
        raise Unavailable('status')
    # A malformed container must not replace the last successful snapshot
    # with a fresh empty report list. A genuine empty list is valid.
    if not isinstance(data.get('included'), list):
        raise Unavailable('status')
    rows = []
    for r in data['included']:
        if not isinstance(r, dict) or r.get('type') != 'status_report':
            continue
        uid, attr = r.get('id'), r.get('attributes')
        if not isinstance(uid, str) or not re.fullmatch('[1-9][0-9]{0,11}', uid) or not isinstance(attr, dict):
            continue
        report, detail = attr.get('report_type'), attr.get('aggregate_state')
        # Better Stack distinguishes how an incident was opened in index.json.
        # Both manual and automatic reports use the public incident route.
        if report in ('manual', 'automatic'):
            report = 'incident'
        if report not in ('maintenance', 'incident') or not isinstance(detail, str) or not re.fullmatch(r'[a-z_]{2,40}', detail):
            continue
        rows.append({'title': clean(attr.get('title')), 'url': STATUS+'/'+report+'/'+uid,
                     'time': stamp(attr.get('starts_at')), 'end': stamp(attr.get('ends_at')), 'state': detail})
    return items(rows, state=state)


def blog():
    text = chain.query('main', 'vm/qrender', BLOG+':')
    pattern = (r'^### \[([^\n]{1,320})\]\((/r/gnoland/blog:p/[a-zA-Z0-9_.-]{1,130})\)\n'
               r'(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})\s*$')
    rows = []
    for name, path, day, month, year in re.findall(pattern, text, re.M):
        if month not in MONTHS:
            continue
        try:
            date = datetime(int(year), MONTHS.index(month)+1, int(day), tzinfo=timezone.utc)
        except ValueError:
            continue
        rows.append({'title': clean(name), 'url': 'https://gno.land'+path,
                     'time': int(date.timestamp()), 'dateOnly': True})
    return items(rows)


def governance():
    text = chain.query('main', 'vm/qrender', DAO+':')
    rows = []
    for part in text.split('\n### ')[1:]:
        title = re.match(r'\[Prop #([1-9][0-9]{0,8}) - (.{1,320})\]\(/r/gov/dao:\1\)\n', part)
        state = re.search(r'^Status: ([A-Z_]{2,32})$', part, re.M)
        if title and state:
            rows.append({'title': '#'+title[1]+' · '+clean(title[2]),
                         'url': 'https://gno.land/r/gov/dao:'+title[1],
                         'state': state[1].lower(), 'time': None})
    return items(rows, ordered=True)


def videos():
    data = fetch_bytes('https://www.youtube.com/feeds/videos.xml?channel_id='+CHANNEL,
                       timeout=5, limit=320000, accept='application/atom+xml')
    text = data.decode('utf-8')
    if '<!' in text.upper().replace('<![CDATA[', '') or '\x00' in text:
        raise Unavailable('xml')
    try:
        root = ElementTree.fromstring(text)
    except ElementTree.ParseError:
        raise Unavailable('xml') from None
    atom = '{http://www.w3.org/2005/Atom}'
    yt = '{http://www.youtube.com/xml/schemas/2015}'
    rows = []
    for entry in root.findall(atom+'entry')[:20]:
        uid = entry.findtext(yt+'videoId') or ''
        if entry.findtext(yt+'channelId') != CHANNEL or not re.fullmatch('[A-Za-z0-9_-]{11}', uid):
            continue
        rows.append({'title': clean(entry.findtext(atom+'title')),
                     'url': 'https://www.youtube.com/watch?v='+uid, 'time': stamp(entry.findtext(atom+'published'))})
    return items(rows)


SOURCES = {'status': (status, 120), 'releases': (releases, 900), 'development': (development, 900),
           'upgrades': (upgrades, 900), 'blog': (blog, 1800), 'governance': (governance, 300),
           'videos': (videos, 1800)}


def feed(cache):
    """A failed or malformed source cannot take the other feeds down."""
    def load(name, get, age):
        try:
            return cache.get(('news', name), get, age, 900 if name == 'status' else 86400)
        except ERRORS:
            return None
    with ThreadPoolExecutor(7) as ex:
        tasks = {name: ex.submit(load, name, get, age) for name, (get, age) in SOURCES.items()}
        result = {key: job.result() for key, job in tasks.items()}
    return {'sources': result, 'checked': int(time.time())}
