"""Shared block heads and incremental, coverage-checked windows for visible dashboards."""
from concurrent.futures import ThreadPoolExecutor
import threading
import time

from . import chain
from .transport import Invalid, Unavailable

LATEST = ('{latestBlockHeight getBlocks(where:{height:{gt:0}},order:{height:DESC},limit:5)'
          '{height time chain_id num_txs}}')


def head(key):
    with ThreadPoolExecutor(2) as executor:
        future = executor.submit(chain.graph, key, LATEST, timeout=5)
        tip = chain.tip(key, strict=False)
        try:
            data = future.result()
            indexed = chain.integer(data['latestBlockHeight'])
            blocks = data['getBlocks']
            if len(blocks) != 5 or abs(indexed - blocks[0]['height']) > 1:
                raise Unavailable('index')
            for i, row in enumerate(blocks):
                if (chain.integer(row['height']) != blocks[0]['height'] - i or
                        row['chain_id'] != tip['chain'] or chain.integer(row['num_txs']) > 100000):
                    raise Unavailable('index')
            blocks = [b for b in blocks if b['height'] <= min(indexed,tip['height'])]
            if not blocks:
                raise Unavailable('index')
            when = [chain.moment(b['time']) for b in blocks]
            if when != sorted(when,reverse=True) or when[0] > tip['time']+1:
                raise Unavailable('index')
        except (Unavailable, ValueError, TypeError, KeyError, IndexError, AttributeError):
            return dict(tip, indexed=None, lag=None, blocks=[])
        end = blocks[0]['height']
        return dict(tip, indexed=end, lag=tip['height'] - end,
                    blocks=[[b['height'],t,b['num_txs']] for b,t in zip(blocks,when)])


def timed(row, seconds=25):
    """A fresh HTTP response can contain an old block during a network halt."""
    return dict(row, delayed=bool(row.get('cachedStale') or abs(time.time()-row['time'])>seconds))


def latest(cache, key):
    chain.network(key)
    result = timed(cache.get(('head',key),lambda:head(key),fresh=1.1,stale=45),20)
    if result.get('lag') is None or result['lag']>3:
        result['delayed'] = True
    return result


class Rolling:
    """Reuse only adjacent windows, checking the join and re-verifying all block counts."""
    def __init__(self):
        self.windows = {}
        self.locks = {(key,n):threading.Lock() for key in chain.NETWORKS for n in (240,1440)}

    def get(self, key, count, top):
        if (key,count) not in self.locks:
            raise Invalid('range')
        with self.locks[key,count]:
            end = top.get('indexed')
            if top.get('cachedStale') or not end or end<count or end > top['height']:
                raise Unavailable('index')
            start = end-count+1
            old = self.windows.get((key,count))
            if old and start <= old[0] <= end:
                prior, blocks, txs = old
                if prior < end:
                    incoming, trades = chain.window(key,prior,end)
                    if incoming[-1] != blocks[0]:
                        self.windows.pop((key,count),None)
                        raise Unavailable('join')
                    blocks = incoming + [b for b in blocks[1:] if b['height']>=start]
                    txs = trades + [t for t in txs if start<=t['block_height']<prior]
            else:
                blocks, txs = chain.window(key,start,end)
            if len(txs)>4500:
                raise Unavailable('limit')
            result = chain.aggregate(key,blocks,txs,keep=True)
            if result['start']!=start or result['height']!=end or result['blocks']!=count:
                raise Unavailable('gap')
            self.windows[key,count] = (end,blocks,txs)
            result.update(tip=top['height'],tipTime=top['time'],lag=top['height']-end,appCount=len(result['apps']))
            return result
