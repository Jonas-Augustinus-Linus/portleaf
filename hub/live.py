"""Shared block heads and incremental, coverage-checked windows for visible dashboards."""
from concurrent.futures import ThreadPoolExecutor
import threading
import time

from . import chain
from .transport import Invalid, Unavailable

BAD_DATA = (Unavailable, ValueError, TypeError, KeyError, IndexError, AttributeError, OverflowError)
LATEST = ('{latestBlockHeight getBlocks(where:{height:{gt:0}},order:{height:DESC},limit:5)'
          '{height time chain_id num_txs}}')


def head(key):
    with ThreadPoolExecutor(2) as executor:
        future = executor.submit(chain.graph, key, LATEST, timeout=5)
        try:
            tip = chain.tip(key, strict=False)
        except BAD_DATA:
            # A missing RPC head cannot authorize a wallet cursor or a quote.
            tip = dict(chain=chain.network(key)['id'], height=None, time=None, rpcUnavailable=True)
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
            recent = [b for b in blocks if b['height'] <= indexed]
            blocks = [b for b in recent if b['height'] <= (tip['height'] or 0)]
            if not blocks:
                # During a coordinated upgrade the public RPC can still report
                # the old chain head while the index has hundreds of new blocks.
                # Keep the wallet cursor unset. Only analytics may use these rows.
                times = [chain.moment(b['time']) for b in recent]
                if (not times or times != sorted(times, reverse=True) or
                        times[-1] < (tip['time'] or 1) or times[0] > time.time()+10 or
                        recent[0]['height'] >= 2**53):
                    raise Unavailable('index')
                return dict(tip, indexed=None, lag=None, blocks=[], indexOnly=True,
                            indexHeight=recent[0]['height'], indexTime=times[0],
                            indexBlocks=[[b['height'],t,b['num_txs']] for b,t in zip(recent,times)])
            when = [chain.moment(b['time']) for b in blocks]
            if when != sorted(when,reverse=True) or when[0] > tip['time']+1:
                raise Unavailable('index')
        except BAD_DATA:
            if tip.get('rpcUnavailable'):
                raise Unavailable('network') from None
            return dict(tip, indexed=None, lag=None, blocks=[])
        end = blocks[0]['height']
        return dict(tip, indexed=end, lag=tip['height'] - end,
                    blocks=[[b['height'],t,b['num_txs']] for b,t in zip(blocks,when)])


def timed(row, seconds=25):
    """A fresh HTTP response can contain an old block during a network halt."""
    return dict(row, delayed=bool(row.get('rpcUnavailable') or row.get('cachedStale') or
                                  abs(time.time()-row['time'])>seconds))


def latest(cache, key):
    chain.network(key)
    result = timed(cache.get(('head',key),lambda:head(key),fresh=1.1,stale=45),20)
    if result.get('lag') is None or result['lag']>3:
        result['delayed'] = True
    return result


def analytics(top):
    """Select an index-only window for charts. Keep the RPC height intact."""
    if not top.get('indexOnly'):
        return top
    return dict(top, indexed=top['indexHeight'], blocks=top['indexBlocks'])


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
            ahead = bool(top.get('indexOnly'))
            limit = top['indexHeight'] if ahead else top['height']
            if top.get('cachedStale') or not end or end<count or end > limit:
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
            if ahead and (end != limit or result['ended'] != top['indexTime']):
                raise Unavailable('clock')
            self.windows[key,count] = (end,blocks,txs)
            result.update(tip=top['height'],tipTime=top['time'],indexOnly=ahead,
                          lag=None if ahead else top['height']-end,appCount=len(result['apps']))
            return result
