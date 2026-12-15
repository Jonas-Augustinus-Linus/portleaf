#!/usr/bin/env python3
"""Test quoted fees against committed balances on a fresh, disposable dev chain."""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from forum_index import ForumIndex
from journal_node import JournalNode
from port import Problem


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


def balance(node, user):
    res = node._rpc('/abci_query?path=%22bank%2Fbalances%2F'+user+'%22')['response']['ResponseBase']
    raw = base64.b64decode(res['Data'], validate=True).decode().strip()
    return int(re.fullmatch(r'"?([0-9]+)ugnot"?', raw)[1])


def run(boundary):
    node = JournalNode()
    try:
        check(node.rpc.startswith('127.0.0.1:') and node.ledger is None and
              node.state(None)['chain'] == 'dev', 'expected disposable dev node')
        head = node.raw_state(None)
        funds = balance(node, node.treasury)
        quote = node.estimate('general', 0, 10, 300)
        # gnodev can commit an empty block after provisioning the package.
        end = node.raw_state(None)
        for h in range(int(head['height'])+1, int(end['height'])+1):
            check(not node._rpc('/block?height='+str(h))['block']['data']['txs'], 'transaction during preview')
        check(head['last']==end['last']==quote['slot']==node.book.head()==0 and
              funds==balance(node, node.treasury), 'estimate altered the ledger')
        alice, bob = node.open_account(), node.open_account()
        first = None
        cases = [(0, '첫 질문', '가'*100), (0, '첫 질문', '가'*100), (1, '', '가'*100),
                 (1, '', '>>1\n'+'x'*4092), (0, 'X'*128, '🙂'*1024),
                 (0, 'é'*64, 'e\u0301'*1365+'!'), (0, '가'*42, '가'*1365+'!'),
                 (1, '', '\n'.join(['line']*80)), (0, 'A', 'x'), (1, '', 'ß'*2048)]
        if boundary:
            cases.extend([(0, '첫 질문', '가'*100)]*(130-len(cases)))
        for i, (topic, title, text) in enumerate(cases, 1):
            author = bob if topic else alice
            raw = text.encode()
            price = quote if i==1 else node.estimate('general', topic, len(title.encode()), len(raw))
            check(price['slot']==i-1 and price['newPage']==int(i==129), 'page or slot')
            payload = dict(title=title, board='general', topic=topic, text=text, estimate=price,
                           digest=hashlib.sha256(raw).hexdigest(), nonce=node.state(author)['nonce'])
            before = balance(node, author)
            if i <= 2:
                wrong = dict(price, fee=price['fee']+1) if i==1 else quote
                try:
                    node.post(author, dict(payload, estimate=wrong))
                except Problem as problem:
                    check(str(problem)=='reprice', 'unexpected quote rejection')
                else:
                    raise RuntimeError('changed or stale quote accepted')
                check(before==balance(node, author) and node.state(None)['last']==i-1, 'debit on rejection')
            proof = node.post(author, payload)
            locked, fee = int(proof['locked']), int(proof['gasFee'])
            delta = before-balance(node, author)
            check(fee==price['fee'] and locked==price['deposit'] and delta==locked+fee and
                  locked<=price['cap']==int(proof['maxDeposit']), 'estimate or balance mismatch')
            check(proof['sourceId']==i and proof['entry']['id']==i and
                  base64.b64decode(proof['content'], validate=True)==raw, 'post mismatch')
            if first is None:
                first = proof
            if i in (1, 2):
                check(delta < 60000, '100 Korean characters should use less than 0.06 TEST GNOT')
            print(json.dumps(dict(number=i, reply=bool(topic), titleBytes=len(title.encode()), bodyBytes=len(raw),
                                  gasUsed=int(proof['gasUsed']), **price, locked=locked, paid=fee, delta=delta)),
                  flush=True)
        node.book = ForumIndex(node)
        check(node.proof(1)==first and node.forum('boards')['boards'][0]['posts']==len(cases), 'rebuilt index')
        check(node.forum('thread/1/0')['count']==5, 'rebuilt replies')
    finally:
        node.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--boundary', action='store_true', help='Continue through the first unallocated page')
    os.umask(0o077)
    run(parser.parse_args().boundary)
