"""Rebuildable views over two append-only realms on one private dev chain.

There is at most one transaction per nonempty block. Merging by height gives
stable, dense journal links even when records, sends and posts are interleaved.
Nothing in these dictionaries is needed in a backup. Bodies stay on the chain.
"""
import base64
from collections import Counter, defaultdict
from functools import lru_cache
import hashlib
import tomllib
from pathlib import Path
import re
import tempfile

from forum_meter import REALM, Meter, arguments
from hub.chain import address
from port import ROOT, Problem

BOARDS = ('general', 'help', 'builders', 'markets', 'governance')
CODES = dict(zip("ghbmv", BOARDS))
PAGE = 8


def _check(ok):
    if not ok:
        raise Problem('mismatch')


def _source(roots):
    files = {name: (ROOT/'forum'/name).read_text(encoding='utf-8')
             for name in ('forum.gno', 'legacy.gno', 'gnomod.toml')}
    if roots:
        # Only integers and fixed enum values. Never interpolate user text.
        _check(all(type(i) is int and i > 0 and board in BOARDS for i, board in roots.items()))
        entries = ''.join(f'\t{i}: "{board}",\n' for i, board in sorted(roots.items()))
        files['legacy.gno'] = 'package forum\n\nvar legacy = map[int]string{\n'+entries+'}\n'
    return files


def _file(node, suffix):
    data = (REALM+suffix).encode().hex()
    result = node._rpc('/abci_query?path=%22vm%2Fqfile%22&data=0x'+data)['response']['ResponseBase']
    if not suffix and (result.get('Error') or {}).get('@type') == '/vm.InvalidPackageError':
        return None
    _check(result['Error'] is None and result.get('Data'))
    return base64.b64decode(result['Data'], validate=True).decode()


def provision(node, roots, install):
    files = _source(roots)
    names = _file(node, '')
    if names is None:
        # Called only for a disposable node, initial provisioning or explicit
        # offline maintenance. An ordinary service restart cannot install code.
        if not install:
            raise Problem('forum_upgrade')
        _check(node.folder == 'journal' and node.realm == 'gno.land/r/demo/portleaf/journal')
        _check(re.fullmatch(r'127\.0\.0\.1:[0-9]{1,5}', node.rpc))
        _check(node._rpc('/status')['node_info']['network'] == 'dev')
        with tempfile.TemporaryDirectory(prefix='portleaf-forum-') as tmp:
            for name, content in files.items():
                (Path(tmp)/name).write_text(content, encoding='utf-8')
            node._tx(node.treasury, 'addpkg', ['-pkgpath', REALM, '-pkgdir', tmp,
                                               '-max-deposit', '100000000ugnot'])
        names = _file(node, '')
    _check(names and set(names.splitlines()) == set(files))
    for name, content in files.items():
        installed = _file(node, '/'+name)
        if name == 'gnomod.toml':
            manifest = tomllib.loads(installed)
            added = manifest.pop('addpkg', {})
            _check(added.get('creator') == node.treasury and int(added.get('height', 0)) > 0)
            _check(manifest == tomllib.loads(content))
        else:
            _check(installed == content)


def decode_record(encoded, number):
    data = base64.b64decode(encoded, validate=True)
    owner, height, stamp, code, parent, title, text = data.decode().split('\n', 6)
    board = CODES.get(code)
    _check(re.fullmatch('[0-9a-z]{7,13}', height))
    height = int(height, 36)
    raw = text.encode()
    _check(address(owner) and board in BOARDS and 0 < len(raw) <= 4096 and text.strip())
    _check(0 < height and 0 < int(stamp) and len(title.encode()) <= 128)
    _check(bool(title) == (int(parent) == 0))
    return (dict(id=number, kind='post', board=board, owner=owner, height=height,
                 time=int(stamp), topic=int(parent) or number, mime='text/plain', title=title,
                 digest=hashlib.sha256(raw).hexdigest(), size=len(raw)), raw)


class ForumIndex:
    def __init__(self, node, install=False):
        self.node = node
        self.entries = {}
        self.source = {}
        self.journal = {}
        self.compact = {}
        self.authors = defaultdict(list)
        self.posts = Counter()
        self.threads = {}
        self.newer, self.older, self.first = {}, {}, {}
        self.topics, self.totals = Counter(), Counter()
        self.estimate = lru_cache(maxsize=64)(self._estimate)
        self.content = lru_cache(maxsize=64)(self._body)
        old = node.raw_state(None)['last']
        legacy = [node.raw_entry(i) for i in range(1, old+1)]
        roots = {e['id']: e['board'] for e in legacy if e['kind']=='post' and e['topic']==e['id']}
        provision(node, roots, install)
        self.meter = Meter(node)
        self._merge(legacy, self.head())

    def render(self, path):
        data = (REALM+':'+path).encode().hex()
        item = self.node._rpc('/abci_query?path=%22vm%2Fqrender%22&data=0x'+data)['response']['ResponseBase']
        if item['Error'] is not None or not isinstance(item['Data'], str):
            raise Problem('read')
        return base64.b64decode(item['Data'], validate=True).decode()

    def head(self):
        m = re.fullmatch('portleaf[.]forum[.]v1/dev/([0-9]{1,12})/(true|false)', self.render('head'))
        if not m:
            raise Problem('network')
        self.new_page = m[2] == 'true'
        return int(m[1])

    def sync(self, old):
        end = self.head()
        _check(old >= len(self.journal) and end >= len(self.compact))
        if end != len(self.compact) or old != len(self.journal):
            self._merge([self.node.raw_entry(i) for i in range(len(self.journal)+1, old+1)], end)

    def _merge(self, old, end):
        pos = 0
        while len(self.compact) < end:
            start = len(self.compact)+1
            batch = self.render('batch/'+str(start)).splitlines()
            _check(len(batch) == min(PAGE, end-start+1))
            for i, line in enumerate(batch, start):
                row, _ = decode_record(line, i)
                while pos < len(old) and old[pos]['height'] < row['height']:
                    self._add(old[pos], False)
                    pos += 1
                self._add(row, True)
        for row in old[pos:]:
            self._add(row, False)

    def _add(self, item, compact):
        ids = self.compact if compact else self.journal
        number, key = item['id'], len(self.entries)+1
        _check(number == len(ids)+1 and key < 10**12)
        _check(key == 1 or item['height'] > self.entries[key-1]['height'])
        entry = dict(item, id=key)
        if entry['kind'] == 'post':
            ref, board = entry['topic'], entry['board']
            _check(board in BOARDS and (compact or not self.compact))
            if ref == number:
                entry['topic'] = key
                self.threads[key] = []
                self.topics[board] += 1
            else:
                root = (self.journal if ref < 0 else ids).get(abs(ref))
                _check(root in self.threads and self.entries[root]['board'] == board)
                entry.update(topic=root, title=self.entries[root]['title'])
            self.threads[entry['topic']].append(entry)
            self._bump(board, entry['topic'])
            self.totals[board] += 1
            if compact:
                self.posts[entry['owner']] += 1
                self.estimate.cache_clear()
        elif entry['kind'] == 'send':
            self.authors[entry['to']].append(entry)
        self.authors[entry['owner']].append(entry)
        ids[number] = key
        self.entries[key] = entry
        self.source[key] = (compact, number)

    def _bump(self, board, root):
        first = self.first.get(board, 0)
        if first == root:
            return
        newer, older = self.newer.get(root), self.older.get(root)
        if newer:
            self.older[newer] = older
        if older:
            self.newer[older] = newer
        if first:
            self.newer[first] = root
        self.newer[root], self.older[root], self.first[board] = 0, first, root

    def entry(self, ident):
        if ident not in self.entries:
            raise Problem('missing')
        return self.entries[ident]

    def parent(self, board, topic):
        if topic == 0:
            return 0
        if topic not in self.threads or self.entries[topic]['board'] != board:
            raise Problem('topic')
        compact, number = self.source[topic]
        return number if compact else -number

    def _estimate(self, board, topic, title_bytes, body_bytes, slot):
        if (board not in BOARDS or not 0 <= topic < 10**12 or not 0 < body_bytes <= 4096
                or not 0 <= title_bytes <= 128 or (topic == 0) != bool(title_bytes)):
            raise Problem('format')
        quote = self.meter.estimate(board, self.parent(board, topic), title_bytes, body_bytes, slot)
        return dict(quote, newPage=int(self.new_page))

    def verify_post(self, ident):
        """Re-read and compare content plus provenance, independent of any body cache."""
        item = self.entry(ident)
        compact, number = self.source[ident]
        _check(compact)
        row, raw = decode_record(self.render('entry/'+str(number)), number)
        title = row['title']
        parent = self.parent(item['board'], item['topic']) if item['topic'] != ident else 0
        _check(row['topic'] == (parent or number))
        row.update(id=ident, topic=item['topic'])
        if parent:
            row['title'] = self.entries[item['topic']]['title']
        _check(row == item)
        return raw, arguments(item['board'], parent, title, raw, number-1)

    def _body(self, ident):
        compact, number = self.source[ident]
        if compact:
            raw, _ = self.verify_post(ident)
        else:
            raw = base64.b64decode(self.node.render('body/'+str(number)), validate=True)
        entry = self.entry(ident)
        _check(len(raw) == entry['size'] and hashlib.sha256(raw).hexdigest() == entry['digest'])
        return base64.b64encode(raw).decode()

    def history(self, who, page):
        values = self.authors.get(who, ())
        end = max(0, len(values)-page*PAGE)
        return dict(rows=list(reversed(values[max(0, end-PAGE):end])), more=end>PAGE)

    def read(self, path):
        if path == 'boards':
            return dict(boards=[dict(board=b, posts=self.totals[b], topics=self.topics[b],
                                     latest=self.threads[self.first[b]][-1] if b in self.first else None)
                                for b in BOARDS])
        kind, value, cursor = path.split('/')
        page = int(cursor)
        if kind == 'topics' and value in BOARDS:
            root = page or self.first.get(value, 0)
            rows = []
            while root and len(rows) < PAGE:
                if root not in self.threads or self.entries[root]['board'] != value:
                    raise Problem('missing')
                thread = self.threads[root]
                rows.append(dict(first=thread[0], latest=thread[-1], count=len(thread)))
                root = self.older[root]
            return dict(topics=rows, next=root, total=self.topics[value])
        if kind == 'thread':
            thread = self.threads.get(int(value), ())
            if 0 <= page*PAGE < len(thread):
                rows = [dict(entry=e, content=self.content(e['id'])) for e in thread[page*PAGE:(page+1)*PAGE]]
                return dict(rows=rows, page=page, count=len(thread), more=(page+1)*PAGE < len(thread))
        raise Problem('missing')
