"""A one-call archive and a test-unit ledger, bound exclusively to a local dev chain."""
import base64
import hashlib
import json
import re
import unicodedata
from urllib.parse import urlsplit

from forum_index import BOARDS, ForumIndex
from forum_meter import REALM, arguments, proof_cost
from hub.chain import address, storage_events
from leaf_node import LeafPool
from rewards_node import RewardPool
from port import DevNode, Problem, check_file

LIMIT = 32768
HEX = re.compile('[a-f0-9]{64}')
MEDIA = ('image/jpeg', 'image/webp')
PLAIN = ('youtube', 'link', 'note', 'digest', 'snapshot')
GAS_SEND = 15000000
GAS_SMALL = 12000000
GAS_LARGE = 18000000
BASE_CAP = 600000
BYTE_CAP = 100


def charge(size):
    return GAS_SMALL if size <= 2048 else GAS_LARGE


def plain(kind, raw):
    text = raw.decode('utf-8')
    if not text.strip() or '\x00' in text or any(unicodedata.category(c)=='Cf' for c in text):
        raise Problem('format')
    if kind == 'youtube' and not re.fullmatch(r'https://www\.youtube\.com/watch\?v=[a-zA-Z0-9_-]{11}', text):
        raise Problem('link')
    if kind == 'link':
        url = urlsplit(text)
        if (not 1 <= len(text) <= 1200 or not text.startswith('https://') or not url.hostname or
                url.username is not None or url.password is not None or url.fragment or url.query or
                not re.fullmatch('[a-z0-9.-]+', url.netloc) or '.' not in url.hostname or
                any(c.isspace() or unicodedata.category(c)[0] == 'C' or c in '\\<>"' for c in text)):
            raise Problem('link')
    if kind == 'digest' and not re.fullmatch(r'sha256:[a-f0-9]{64}\nbytes:[1-9][0-9]{0,14}', text):
        raise Problem('digest')
    if kind == 'snapshot':
        # Snapshots are user-saved text, not attested input to an exchange.
        if len(raw)>4096 or not text.startswith('Portleaf · '):
            raise Problem('format')


def unpack(body):
    kind, title, mime = body['kind'], body['title'], body['mime']
    encoded, digest = body['content'], body['digest']
    if not isinstance(encoded, str) or not isinstance(digest, str) or not HEX.fullmatch(digest):
        raise Problem('format')
    raw = base64.b64decode(encoded, validate=True)
    if (not 0 < len(raw) <= LIMIT or base64.b64encode(raw).decode() != encoded):
        raise Problem('size')
    if hashlib.sha256(raw).hexdigest() != digest:
        raise Problem('digest')
    if (not isinstance(title, str) or not title.strip() or title != title.strip() or len(title.encode())>128 or
            any(not c.isprintable() or c in '/\\"' for c in title)):
        raise Problem('name')
    if kind in PLAIN:
        if mime != 'text/plain':
            raise Problem('format')
        plain(kind, raw)
    elif kind == 'file' or (kind == 'copy' and mime in MEDIA):
        check_file(title, mime, raw)
    else:
        raise Problem('format')
    return kind, title, mime, raw, digest


class JournalNode(DevNode):
    folder = 'journal'
    realm = 'gno.land/r/demo/portleaf/journal'

    book = None
    leaf = None
    rewards = None

    def __init__(self, *, ledger=None, compact=True, install=False, leaf=False, rewards=False, **kwargs):
        super().__init__(ledger=ledger, **kwargs)
        try:
            if compact:
                self.book = ForumIndex(self, install=install or ledger is None)
            if leaf:
                self.leaf = LeafPool(self, install=install or ledger is None)
            if rewards:
                self.rewards = RewardPool(self, install=install or ledger is None)
        except BaseException:
            self.close()
            raise

    def gas_limit(self, action, args):
        if action == 'addpkg':
            return 100000000
        if action == 'call' and args[args.index('-func')+1] == 'Save':
            data = args[args.index('-args')+7]
            return charge(len(base64.b64decode(data, validate=True)))
        return GAS_SEND

    def deposit_limit(self, name, values):
        # Pass a real upper bound to gnokey. Never treat the byte count as an exact deposit.
        if name == 'Save':
            return BASE_CAP + BYTE_CAP*len(base64.b64decode(values[3],validate=True))
        return BASE_CAP

    def raw_state(self, who):
        if who and not address(who):
            raise Problem('wallet')
        data = json.loads(self.render('state/'+(who or '-')))
        if data.get('chain') != 'dev' or type(data.get('last')) is not int:
            raise Problem('network')
        return data

    def state(self, who):
        with self.lock:
            data = self.raw_state(who)
            if self.book:
                self.book.sync(data['last'])
                data['last'] = len(self.book.entries)
                if data['active']:
                    data['nonce'] += self.book.posts[who]
                    data['count'] += self.book.posts[who]
        data.update(address=who, realm=self.realm, limit=LIMIT, persistent=bool(self.ledger),
                    fees={'send': GAS_SEND//1000, 'small': GAS_SMALL//1000, 'large': GAS_LARGE//1000,
                          'threshold': 2048, 'baseCap': BASE_CAP, 'byteCap': BYTE_CAP})
        return data

    def history(self, who, page=0):
        if not address(who) or type(page) is not int or not 0 <= page <= 1000000:
            raise Problem('wallet')
        if self.book:
            with self.lock:
                return self.book.history(who, page)
        return json.loads(self.render('history/'+who+'/'+str(page)))

    def raw_entry(self, ident):
        if type(ident) is not int or not 1 <= ident < 10**12:
            raise Problem('missing')
        row = json.loads(self.render('entry/'+str(ident)))
        if not row or row.get('id') != ident or not address(row.get('owner')):
            raise Problem('missing')
        return row

    def entry(self, ident):
        if type(ident) is not int or not 1 <= ident < 10**12:
            raise Problem('missing')
        return self.book.entry(ident) if self.book else self.raw_entry(ident)

    def proof(self, ident):
        with self.lock:
            return self._proof(ident)

    def _proof(self, ident):
        row = self.entry(ident)
        compact, local = self.book.source[ident] if self.book else (False, ident)
        if self.book and not compact and dict(self.raw_entry(local), id=ident) != row:
            raise Problem('mismatch')
        h = row['height']
        block = self.ledger.block(self,h) if self.ledger else self._rpc('/block?height='+str(h))['block']
        if block['header']['chain_id'] != 'dev' or int(block['header']['height']) != h or len(block['data']['txs']) != 1:
            raise Problem('mismatch')
        raw = base64.b64decode(block['data']['txs'][0], validate=True)
        realm = REALM if compact else self.realm
        if realm.encode() not in raw:
            raise Problem('mismatch')
        proof = {'format': 'portleaf.journal.v1', 'network': 'dev', 'realm': realm, 'entry': row,
                 'transaction': hashlib.sha256(raw).hexdigest(), 'blockTime': block['header']['time']}
        if local != ident or compact:
            proof['sourceId'] = local
        if compact:
            data, args = self.book.verify_post(ident)
            fee, limit = proof_cost(raw, row['owner'], args)
            proof.update(format='portleaf.forum.v1', content=base64.b64encode(data).decode(),
                         gasFee=str(fee), maxDeposit=str(limit))
        elif row['kind'] == 'send':
            if b'Send' not in raw or row['to'].encode() not in raw or row['amount'].encode() not in raw:
                raise Problem('mismatch')
        else:
            payload = self.render('body/'+str(local))
            data = base64.b64decode(payload, validate=True)
            method = b'Post' if row['kind']=='post' else b'Save'
            if (len(data) != row['size'] or len(data)>LIMIT or hashlib.sha256(data).hexdigest()!=row['digest']
                    or row['digest'].encode() not in raw or method not in raw):
                raise Problem('digest')
            proof['content'] = payload
        if not self.ledger or h > len(self.ledger.history):
            result = self._rpc('/block_results?height='+str(h))['results']['deliver_tx']
            if len(result)!=1 or result[0]['ResponseBase']['Error'] is not None:
                raise Problem('mismatch')
            cost = storage_events(result[0]['ResponseBase'])
            if cost:
                proof['locked'] = cost['locked']
            proof['gasUsed'] = str(result[0]['GasUsed'])
            if compact and (not cost or not 0 < int(cost['locked']) <= limit or
                            int(result[0]['GasWanted']) != fee*1000 or not 0 < int(proof['gasUsed']) <= fee*1000):
                raise Problem('mismatch')
        return proof

    def _account(self, who, nonce):
        state = self.state(who)
        if not state.get('active') or type(nonce) is not int or nonce != state['nonce']:
            raise Problem('conflict')
        return state

    def _verified(self, number, tx):
        if self.book:
            self.book.sync(self.raw_state(None)['last'])
        result = self.proof(number)
        if (result['entry']['height'] != tx['height'] or
                result['transaction'] != base64.b64decode(tx['hash'], validate=True).hex()):
            raise Problem('mismatch')
        return result

    def send(self, who, to, amount, nonce):
        if not address(to) or to == who:
            raise Problem('recipient')
        if not isinstance(amount, str) or not re.fullmatch('[1-9][0-9]{0,12}', amount):
            raise Problem('amount')
        with self.lock:
            state = self._account(who, nonce)
            target = self.state(to)
            if not target['active']:
                raise Problem('recipient')
            if int(amount)>int(state['balance']):
                raise Problem('balance')
            old_nonce = nonce - self.book.posts[who] if self.book else nonce
            tx = self._call(who, 'Send', to, amount, old_nonce)
            proof = self._verified(state['last']+1, tx)
            row = proof['entry']
            if ((row['owner'],row['to'],row['amount']) != (who,to,amount) or
                    int(self.state(who)['balance']) != int(state['balance'])-int(amount) or
                    int(self.state(to)['balance']) != int(target['balance'])+int(amount)):
                raise Problem('mismatch')
            return proof

    def save(self, who, body):
        kind, title, mime, raw, digest = unpack(body)
        nonce = body['nonce']
        with self.lock:
            if not address(who):
                raise Problem('wallet')
            existing = self.render('find/'+who+'/'+digest)
            if existing != '0' and existing.isdigit():
                number = self.book.journal[int(existing)] if self.book else int(existing)
                return dict(self.proof(number), duplicate=True)
            state = self._account(who, nonce)
            old_nonce = nonce - self.book.posts[who] if self.book else nonce
            tx = self._call(who, 'Save', kind, title, mime, base64.b64encode(raw).decode(), digest, old_nonce)
            proof = self._verified(state['last']+1, tx)
            row = proof['entry']
            if (row['owner'], row['title'], row['mime'], row['kind'], row['digest']) != (who,title,mime,kind,digest):
                raise Problem('mismatch')
            return proof

    def forum(self, path):
        if self.book:
            with self.lock:
                return self.book.read(path)
        data = json.loads(self.render(path))
        if not isinstance(data,dict):
            raise Problem('missing')
        for row in data.get('rows',[]):
            raw = base64.b64decode(row['content'],validate=True)
            entry = row['entry']
            if (entry['kind']!='post' or len(raw)!=entry['size'] or
                    hashlib.sha256(raw).hexdigest()!=entry['digest']):
                raise Problem('mismatch')
        return data

    def estimate(self, board, topic, title_bytes, body_bytes):
        with self.lock:
            if not self.book:
                raise Problem('estimate')
            self.book.sync(self.raw_state(None)['last'])
            return dict(self.book.estimate(board, topic, title_bytes, body_bytes, len(self.book.compact)))

    def post(self, who, data):
        section, parent = data['board'],data['topic']
        title, text, nonce, digest = data['title'],data['text'],data['nonce'],data['digest']
        if section not in BOARDS or type(parent) is not int or not 0 <= parent < 10**12:
            raise Problem('topic')
        if (type(title) is not str or len(title.encode())>128 or (parent and title) or
                (not parent and (not title.strip() or title!=title.strip() or not title.isprintable()))):
            raise Problem('name')
        if (type(text) is not str or not text or text != text.strip() or len(text.encode())>4096 or
                any(not c.isprintable() and c not in '\t\n' for c in text)):
            raise Problem('text')
        raw = text.encode()
        if hashlib.sha256(raw).hexdigest()!=digest:
            raise Problem('digest')
        with self.lock:
            state = self._account(who, nonce)
            if not self.book:
                raise Problem('forum_upgrade')
            slot = len(self.book.compact)
            quote = self.book.estimate(section, parent, len(title.encode()), len(raw), slot)
            reviewed = data.get('estimate')
            if (type(reviewed) is not dict or reviewed != quote or
                    any(type(n) is not int for n in reviewed.values())):
                raise Problem('reprice')
            args = arguments(section, self.book.parent(section, parent), title, raw, slot)
            # Exact bytes are available only after consent. A concurrent append,
            # costly payload or stale review cannot raise the approved ceiling.
            used, locked = self.book.meter.simulate(args)
            if used+20000 > quote['fee']*1000 or locked > quote['cap']:
                raise Problem('reprice')
            params = ['-max-deposit', str(quote['cap'])+'ugnot', '-pkgpath', REALM, '-func', 'Post']
            for value in args:
                params += ['-args', value]
            tx = self._tx(who, 'call', params, gas=quote['fee']*1000)
            proof = self._verified(state['last']+1,tx)
            item = proof['entry']
            if (item['kind']!='post' or item['board']!=section or item['topic']!=(parent or item['id']) or
                    item['owner']!=who or item['digest']!=digest or (not parent and item['title']!=title)):
                raise Problem('mismatch')
            return proof
