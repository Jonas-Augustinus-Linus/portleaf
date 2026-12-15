"""Unsigned simulation of a single compact Post on our private Gno dev worker.

Only the sizes of a draft are needed. No keyring, signature or broadcast API.
The field numbers here mirror vm.m_call, std.Tx and abci.ResponseDeliverTx in
the pinned Gno runtime. Reject unexpected wire types, missing or duplicate data.
"""
import base64
import hashlib
import json
import re

from port import Problem

REALM = 'gno.land/r/demo/portleaf/forum'
GAS_LIMIT = 30000000
DEPOSIT_LIMIT = 600000


def _varint(n):
    data = bytearray()
    while n >= 128:
        data.append((n & 127) | 128)
        n >>= 7
    data.append(n)
    return bytes(data)


def _field(tag, value):
    if isinstance(value, int):
        if value < 0:
            raise Problem('estimate')
        return _varint(tag << 3) + _varint(2 * value)
    if isinstance(value, str):
        value = value.encode()
    return _varint(tag << 3 | 2) + _varint(len(value)) + value


def _fields(data):
    """Only nonnegative sint64 and length-delimited fields are expected."""
    if not isinstance(data, bytes) or len(data) > 65536:
        raise Problem('estimate')
    offset = 0

    def number():
        nonlocal offset
        n = 0
        for shift in range(0, 70, 7):
            if offset >= len(data):
                break
            b = data[offset]
            offset += 1
            n |= (b & 127) << shift
            if b < 128 and n < 1 << 64:
                return n
        raise Problem('estimate')

    result = {}
    while offset < len(data):
        tag, wire = divmod(number(), 8)
        if tag < 1 or tag in result:
            raise Problem('estimate')
        n = number()
        if wire == 0 and n % 2 == 0:
            result[tag] = n // 2
        elif wire == 2 and n <= len(data) - offset:
            result[tag] = data[offset:offset+n]
            offset += n
        else:
            raise Problem('estimate')
    return result


def _envelope(kind, data):
    return _field(1, kind) + _field(2, data)


def _signature(pub):
    key = _envelope('/tm.PubKeySecp256k1', _field(1, pub))
    return _field(1, key) + _field(2, bytes(64))


def _message(who, args, cap):
    payload = (_field(1, who) + _field(3, str(cap)+'ugnot') + _field(4, REALM) +
               _field(5, 'Post') + b''.join(_field(6, str(x)) for x in args))
    return _envelope('/vm.m_call', payload)


def arguments(board, parent, title, raw, slot):
    return [board, str(parent), title, base64.b64encode(raw).decode(),
            hashlib.sha256(raw).hexdigest(), str(slot)]


def _coins(data):
    if not isinstance(data, bytes) or not re.fullmatch(rb'[1-9][0-9]{0,8}ugnot', data):
        raise Problem('estimate')
    return int(data[:-5])


def proof_cost(raw, owner, args):
    """Compare the exact encoded call, including the digest, against the block."""
    tx = _fields(raw)
    fees = _fields(tx.get(2))
    amount = _coins(fees.get(2))
    message = _fields(tx.get(1))
    call = message.get(2)
    # The first fields of this no-send message are caller and max_deposit.
    prefix = _field(1, owner) + _varint(3 << 3 | 2)
    if not isinstance(call, bytes) or not call.startswith(prefix) or len(call) <= len(prefix):
        raise Problem('mismatch')
    size = call[len(prefix)]
    cap = _coins(call[len(prefix)+1:len(prefix)+1+size])
    if (set(tx) != {1, 2, 3} or fees.get(1) != amount*1000 or amount > GAS_LIMIT//1000
            or cap > DEPOSIT_LIMIT or tx[1] != _message(owner, args, cap)):
        raise Problem('mismatch')
    return amount, cap


def _result(raw, expected):
    response = _fields(raw)
    base = _fields(response.get(1))
    used = response.get(3)
    if (1 in base or base.get(2, b'').strip() != f'({expected+1} int)'.encode()
            or response.get(2) != GAS_LIMIT or type(used) is not int or not 0 < used <= GAS_LIMIT):
        raise Problem('estimate')
    event = _fields(base.get(3))
    deposit = _fields(event.get(2))
    added = deposit.get(1)
    locked = _coins(deposit.get(2))
    if (event.get(1) != b'/tm.StorageDepositEvent' or deposit.get(3) != REALM.encode()
            or type(added) is not int or not 0 < added <= 6000 or added*100 != locked):
        raise Problem('estimate')
    return used, locked


def _sample(size):
    # Keep both ends multibyte when possible, to exercise Unicode validation.
    if size < 6:
        return 'x'*size
    return '글' + 'x'*(size-6) + '글'


class Meter:
    """A public dev account provides the serialized key length and fee balance.
    The synthetic signature is all zeroes, as in gnokey's MsgCall simulation.
    Only a loopback .app/simulate query is possible on this path.
    """
    def __init__(self, node):
        if not re.fullmatch(r'127\.0\.0\.1:[0-9]{1,5}', node.rpc) or node._rpc('/status')['node_info']['network'] != 'dev':
            raise Problem('network')
        self.node = node
        response = node._rpc('/abci_query?path=%22auth%2Faccounts%2F'+node.treasury+'%22')['response']['ResponseBase']
        account = json.loads(base64.b64decode(response['Data'], validate=True))['BaseAccount']
        key = account['public_key']
        pub = base64.b64decode(key['value'], validate=True)
        if (response['Error'] is not None or account['address'] != node.treasury or
                key['@type'] != '/tm.PubKeySecp256k1' or len(pub) != 33):
            raise Problem('network')
        self.empty = _signature(pub)

    def simulate(self, args):
        call = _message(self.node.treasury, args, DEPOSIT_LIMIT)
        fee = _field(1, GAS_LIMIT) + _field(2, str(GAS_LIMIT//1000)+'ugnot')
        empty_tx = _field(1, call) + _field(2, fee) + _field(3, self.empty)
        res = self.node._rpc('/abci_query?path=%22.app%2Fsimulate%22&data=0x'+empty_tx.hex())['response']
        if res['ResponseBase']['Error'] is not None or not res.get('Value'):
            raise Problem('estimate')
        return _result(base64.b64decode(res['Value'], validate=True), int(args[-1]))

    def estimate(self, board, parent, title_bytes, body_bytes, slot):
        args = arguments(board, parent, _sample(title_bytes), _sample(body_bytes).encode(), slot)
        used, locked = self.simulate(args)
        # A bounded cushion covers text-dependent work, a new account, and a
        # different number of height digits. Actual gas payment is fixed at quote.
        fee = (used*110+99999)//100000 + 450
        cap = locked + 1000
        if fee*1000 > GAS_LIMIT or cap > DEPOSIT_LIMIT:
            raise Problem('estimate')
        return dict(slot=slot, fee=fee, deposit=locked, cap=cap)
