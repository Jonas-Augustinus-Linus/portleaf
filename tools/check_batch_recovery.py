#!/usr/bin/env python3
"""Crash and cold-copy test for a pending buyback on a disposable dev ledger.

No URL or service directory is accepted. Only the process created inside this
temporary directory can be interrupted. Installed services never import this.
"""
from contextlib import contextmanager
import os
from pathlib import Path
import secrets
import shutil
import sys
import tempfile
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import leaf_node
from durable import Ledger
from journal_node import JournalNode
from leaf_audit import LEAF, check
from ledger_admin import fresh
from port import Problem
from realm_source import provision_source
from tools.compare_leaf import START, Trial, gas_limit, price, variant


class Reopened(Trial):
    def __init__(self, node, source):
        self.node=node
        check(node.rpc.startswith('127.0.0.1:') and node._rpc('/status')['node_info']['network']=='dev')
        provision_source(node,'leaf',source,False)
        check(self._bank(None)['supply']>0)


def exercise():
    target=10000
    limit=10
    files=variant(target,limit)
    with tempfile.TemporaryDirectory(prefix='batch-recovery-') as tmp:
        root=Path(tmp)
        key=(secrets.token_hex(32)+'\n').encode()
        (root/'leaf').mkdir()
        for name,body in files.items():
            (root/'leaf'/name).write_text(body)
        with patch.object(leaf_node,'ROOT',root):
            fresh(root,'journal',key,pool_fixture='v1')

        @contextmanager
        def open_copy(name):
            chain=JournalNode(ledger=Ledger(root/name,'journal',key))
            try:
                yield Reopened(chain,files)
            finally:
                chain.close()

        def trade(pool, ident, before, size):
            q=price(before,'GNOT',size,target,limit)
            gas=gas_limit(True,bool(q['budget']))
            tx=pool.submit(q,ident,who,gas)
            bank,_=pool.record(tx,who,ident,q,target,gas)
            check(bank['supply']==bank['y']+bank['leaf'])
            return q

        with open_copy('live') as pool:
            who=pool.open_account()
            state=START
            for i in range(1,10):
                state=trade(pool,i,state,10_000_000)
            before=pool._bank(who)
            check(before['supply']==LEAF and before['vaultGnot']==45000 and state['pending']==9000)
            tip=pool._entry(9)
            pool.node.proc.kill()
            pool.node.proc.wait(15)
        shutil.copytree(root/'live',root/'cold')
        print('PASS hard stop with 0.009 TEST GNOT pending',flush=True)
        with open_copy('live') as pool:
            check(pool._bank(who)==before and pool._entry(9)==tip)
            ready=price(state,'GNOT',10_000_000,target,limit)
            for n,q in [(9,ready),(10,dict(ready,output=ready['output']+1))]:
                try:
                    pool.submit(q,n,who,10_000_000)
                except Problem as e:
                    check(str(e)=='transaction')
                else:
                    raise RuntimeError('unexpected execution')
                # A failed signed call can still cost gas. No app payment or
                # native burn may have settled, and no receipt may be added.
                check(pool._bank(None)==before_no_wallet(before))
            after=trade(pool,10,state,10_000_000)
            check(after['spent']==10000 and after['pending']==0 and after['burn']>0)
            at_ten=pool._bank(None)
            for i in range(11,21):
                after=trade(pool,i,after,100_000)
            check(after['budget']==100 and after['spent']==10100 and after['pending']==0)
            at_twenty=pool._bank(who)
        with open_copy('live') as pool:
            check(pool._bank(who)==at_twenty)
        print('PASS stale and wrong quotes did not settle. Once at target, once by trade count.',flush=True)
        with open_copy('cold') as pool:
            check(pool._bank(who)==before and pool._entry(9)==tip)
            trade(pool,10,state,10_000_000)
            check(pool._bank(None)==at_ten)
        print('PASS cold-copy restore, signer, queued funds, supply and post-trigger reserves',flush=True)


def before_no_wallet(state):
    return dict({k:v for k,v in state.items() if k not in ('gnot','leaf')},address=None)


if __name__=='__main__':
    os.umask(0o077)
    exercise()
