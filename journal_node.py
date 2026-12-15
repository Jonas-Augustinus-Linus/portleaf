"""A one-call archive and a test-unit ledger, bound exclusively to a local dev chain."""
import base64
import hashlib
import json
import re
import unicodedata
from urllib.parse import urlsplit

from hub.chain import address, storage_events
from port import DevNode, Problem, check_file

LIMIT = 32768
HEX = re.compile('[a-f0-9]{64}')
MEDIA = ('image/jpeg', 'image/webp')
PLAIN = ('youtube', 'link', 'note', 'digest', 'snapshot')
GAS_SEND = 15000000
GAS_POST = 30000000
BOARDS = ('general','help','builders','markets','governance')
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

    def gas_limit(self, action, args):
        if action == 'call' and args[args.index('-func')+1] == 'Save':
            data = args[args.index('-args')+7]
            return charge(len(base64.b64decode(data, validate=True)))
        if action == 'call' and args[args.index('-func')+1] == 'Post':
            return GAS_POST
        return GAS_SEND

    def deposit_limit(self, name, values):
        # Pass a real upper bound to gnokey. Never treat the byte count as an exact deposit.
        if name == 'Save':
            return BASE_CAP + BYTE_CAP*len(base64.b64decode(values[3],validate=True))
        if name == 'Post':
            return 1300000
        return BASE_CAP

    def state(self, who):
        if who and not address(who):
            raise Problem('wallet')
        data = json.loads(self.render('state/'+(who or '-')))
        if data.get('chain') != 'dev' or type(data.get('last')) is not int:
            raise Problem('network')
        data.update(address=who, realm=self.realm, limit=LIMIT, persistent=bool(self.ledger),
                    fees={'send': GAS_SEND//1000, 'post': GAS_POST//1000, 'postCap': 1300000, 'small': GAS_SMALL//1000, 'large': GAS_LARGE//1000,
                          'threshold': 2048, 'baseCap': BASE_CAP, 'byteCap': BYTE_CAP})
        return data

    def history(self, who, page=0):
        if not address(who) or type(page) is not int or not 0 <= page <= 1000000:
            raise Problem('wallet')
        return json.loads(self.render('history/'+who+'/'+str(page)))

    def entry(self, ident):
        if type(ident) is not int or not 1 <= ident < 10**12:
            raise Problem('missing')
        row = json.loads(self.render('entry/'+str(ident)))
        if not row or row.get('id') != ident or not address(row.get('owner')):
            raise Problem('missing')
        return row

    def proof(self, ident):
        row = self.entry(ident)
        h = row['height']
        block = self.ledger.block(self,h) if self.ledger else self._rpc('/block?height='+str(h))['block']
        if block['header']['chain_id'] != 'dev' or int(block['header']['height']) != h or len(block['data']['txs']) != 1:
            raise Problem('mismatch')
        raw = base64.b64decode(block['data']['txs'][0], validate=True)
        if self.realm.encode() not in raw:
            raise Problem('mismatch')
        proof = {'format': 'portleaf.journal.v1', 'network': 'dev', 'realm': self.realm, 'entry': row,
                 'transaction': hashlib.sha256(raw).hexdigest(), 'blockTime': block['header']['time']}
        if row['kind'] == 'send':
            if b'Send' not in raw or row['to'].encode() not in raw or row['amount'].encode() not in raw:
                raise Problem('mismatch')
        else:
            payload = self.render('body/'+str(ident))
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
        return proof

    def _account(self, who, nonce):
        state = self.state(who)
        if not state.get('active') or type(nonce) is not int or nonce != state['nonce']:
            raise Problem('conflict')
        return state

    def _verified(self, number, tx):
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
            tx = self._call(who, 'Send', to, amount, nonce)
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
                return dict(self.proof(int(existing)), duplicate=True)
            state = self._account(who, nonce)
            tx = self._call(who, 'Save', kind, title, mime, base64.b64encode(raw).decode(), digest, nonce)
            proof = self._verified(state['last']+1, tx)
            row = proof['entry']
            if (row['owner'], row['title'], row['mime'], row['kind'], row['digest']) != (who,title,mime,kind,digest):
                raise Problem('mismatch')
            return proof

    def forum(self, path):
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

    def post(self, who, data):
        section, parent = data['board'],data['topic']
        title, text, nonce, digest = data['title'],data['text'],data['nonce'],data['digest']
        if section not in BOARDS or type(parent) is not int or not 0 <= parent < 10**12:
            raise Problem('topic')
        if (type(title) is not str or len(title.encode())>128 or (parent and title) or
                (not parent and (not title.strip() or title!=title.strip() or not title.isprintable()))):
            raise Problem('name')
        if (type(text) is not str or not text.strip() or len(text.encode())>4096 or
                any(not c.isprintable() and c not in '\t\n' for c in text)):
            raise Problem('text')
        raw = text.encode()
        if hashlib.sha256(raw).hexdigest()!=digest:
            raise Problem('digest')
        with self.lock:
            state = self._account(who, nonce)
            if parent:
                initial = self.entry(parent)
                if (initial['kind']!='post' or initial['topic']!=parent or initial['board']!=section):
                    raise Problem('topic')
            tx = self._call(who,'Post',section,parent,title,base64.b64encode(raw).decode(),digest,nonce)
            proof = self._verified(state['last']+1,tx)
            item = proof['entry']
            if (item['kind']!='post' or item['board']!=section or item['topic']!=(parent or item['id']) or
                    item['owner']!=who or item['digest']!=digest):
                raise Problem('mismatch')
            return proof
