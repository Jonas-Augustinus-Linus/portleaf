"""LEAF v2 rules in millionths. Independent integer model for quotes and receipt replay."""
import re

from hub.chain import address
from leaf_audit import check, out
from port import Problem

REALM = 'gno.land/r/demo/portleaf/rewards'
DENOM = '/' + REALM + ':uleaf'
UNITS, SEED_GNOT, MAX_RESERVE = 1, 10**10, 10**12
CEILING, SEED, WIDTH = 10**12, 10**10, 1_980_000_000_000
MAX = {'GNOT': 100_000_000, 'LEAF': 10_000_000_000}
RATES = {'swap': 5, 'limit': 10, 'quick': 15}
TARGET, TIMEOUT, THANKS = 10_000, 10, 1_000
GAS, CAP = 18_000_000, 400_000
SAFE = 2**53 - 1
RESERVES = ('x', 'y', 'fees', 'spent', 'burned', 'credits', 'swaps', 'last',
            'limits', 'quick', 'limitFees', 'quickFees', 'tips')
FILL = ('output', 'fee', 'liquidity', 'budget', 'burn', 'credit', 'reward')
GUARDS = ('minimum', 'after', 'expires')
KEYS = ('id', 'height', 'time', 'owner', 'mode', 'asset', 'amount',
        *FILL, *GUARDS, 'post', 'postBytes', 'recipient', 'digest', *RESERVES)
TEXT = ('owner', 'mode', 'asset', 'recipient', 'digest')
PERSONAL = ('gnot', 'leaf', 'earned', 'received', 'sent', 'myFees', 'fills')
EMPTY = dict.fromkeys(RESERVES, 0)
INITIAL = dict(EMPTY, x=SEED_GNOT, y=SEED)


def issued(credits):
    """Account for halves via the gross curve. Burning never restores the mint budget."""
    check(type(credits) is int and 0 <= credits <= SAFE)
    era, into = divmod(credits, WIDTH)
    left = (CEILING - SEED) >> era
    return CEILING - left + into * (left - left // 2) // WIDTH


def check_pool(s):
    check(all(type(s[k]) is int and 0 <= s[k] <= SAFE for k in RESERVES))
    check(0 < s['y'] <= issued(s['credits']) - s['burned'] and 0 < s['x'] <= MAX_RESERVE)
    check(s['credits'] <= s['fees'] and s['spent'] <= s['fees']//5 and s['last'] <= s['swaps'])
    check(s['limits'] + s['quick'] <= s['swaps'] and s['limitFees'] + s['quickFees'] <= s['fees'])
    check(s['swaps'] + s['tips'] < 10**12)


def quote(prev, mode, asset, amount):
    if (type(asset) is not str or asset not in MAX or type(amount) is not int or
            not 0 < amount <= MAX[asset] or type(mode) is not str or mode not in RATES or
            (mode == 'quick' and asset != 'GNOT')):
        raise Problem('amount')
    check_pool(prev)
    s = {k: prev[k] for k in RESERVES}
    x, y, f, c = (s[k] for k in ('x', 'y', 'fees', 'credits'))
    check(f <= SAFE - 2_000_000_000)
    buy = asset == 'GNOT'
    g = amount if buy else out(amount, y, x)
    fee = g * RATES[mode] // 10_000
    leaf = out(amount-fee, x, y) if buy else amount
    output = leaf if buy else g-fee
    x += (g-fee) if buy else -g
    y += -leaf if buy else leaf
    if (g < 10_000 or output <= 0 or not 0 < x <= MAX_RESERVE or not 0 < y <= issued(c)-s['burned']):
        raise Problem('amount')
    # Reward only the common component, with a second limit on the LEAF leg.
    credit = min(g//2000, leaf//(1000*UNITS))
    reward = issued(c+credit) - issued(c)
    lp = (f+fee)*3//5 - f*3//5
    s.update(fees=f+fee, credits=c+credit, swaps=s['swaps']+1)
    if mode != 'swap':
        s['limits' if mode == 'limit' else 'quick'] += 1
        s[mode+'Fees'] += fee
    x += lp
    if x > MAX_RESERVE:
        raise Problem('amount')
    budget = burn = 0
    pot = s['fees']//5 - s['spent']
    if pot and (pot >= TARGET or s['swaps']-s['last'] >= TIMEOUT):
        if pot > MAX['LEAF']:
            raise Problem('amount')
        burn = out(pot, x, y)
        if burn:
            budget = pot
            s.update(last=s['swaps'], spent=s['spent']+pot, burned=s['burned']+burn)
    s.update(x=x+budget, y=y-burn)
    check_pool(s)
    return dict(s, mode=mode, asset=asset, amount=amount, output=output, fee=fee, liquidity=lp,
                budget=budget, burn=burn, credit=credit, reward=reward, post=0, postBytes=0, recipient='-', digest='-')


def guard(previous, e, now):
    if any(type(e[k]) is not int or not 0 <= e[k] <= SAFE for k in GUARDS):
        raise Problem('condition')
    if e['mode'] == 'swap':
        if any(e[k] for k in GUARDS):
            raise Problem('condition')
        return
    if (not 0 < e['minimum'] <= e['output'] or e['after'] > previous['swaps'] or
            (e['mode'] == 'quick' and e['after'] == previous['swaps']) or
            not now < e['expires'] <= now + 600):
        raise Problem('condition')


def gas(post_bytes=0):
    # Reading the immutable post and validating all bytes scales with its length.
    check(type(post_bytes) is int and 0 <= post_bytes <= 4096)
    return (16_000+12*post_bytes)*1000 if post_bytes else GAS


def transfer(prev, post, post_bytes, recipient, digest):
    s = {k: prev[k] for k in RESERVES}
    s['tips'] += 1
    return dict(s, **dict.fromkeys((*FILL[1:], *GUARDS), 0), mode='thanks', asset='LEAF', amount=THANKS,
                output=THANKS, post=post, postBytes=post_bytes, recipient=recipient, digest=digest)


def check_entry(e, previous, issuer):
    check(set(e) == set(KEYS) and address(e['owner']) and all(type(e[k]) is str for k in TEXT))
    check(all(type(e[k]) is int and 0 <= e[k] <= SAFE for k in KEYS if k not in TEXT))
    check(e['height'] > 0 and e['time'] > 0 and e['id'] == e['swaps'] + e['tips'])
    check_pool(e)
    if e['id'] == 0:
        check(e['owner'] == issuer and previous is None)
        expected = dict(INITIAL, **dict.fromkeys((*FILL[1:], *GUARDS), 0),
                        mode='seed', asset='GNOT', amount=SEED_GNOT, output=SEED, post=0, postBytes=0, recipient='-', digest='-')
    else:
        check(previous and type(previous['id']) is int and type(previous['height']) is int and
              previous['id'] == e['id']-1 and 0 < previous['height'] < e['height'])
        check_pool(previous)
        if e['mode'] == 'thanks':
            check(address(e['recipient']) and e['recipient'] != e['owner'] and 0 < e['post'] < 10**12)
            check(1 <= e['postBytes'] <= 4096 and re.fullmatch('[a-f0-9]{64}', e['digest']))
            expected = transfer(previous, e['post'], e['postBytes'], e['recipient'], e['digest'])
        else:
            expected = quote(previous, e['mode'], e['asset'], e['amount'])
            guard(previous, e, e['time'])
    check(all(e[k] == v for k, v in expected.items()))
