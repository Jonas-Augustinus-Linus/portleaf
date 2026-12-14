import base64
import hashlib
import json
import unittest
from unittest.mock import patch

from hub import chain as c

ALICE = 'g1dntglm6rhslff3h834rxe6g9sj5xwnyfcnp6ct'
BOB = 'g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5'
PATH = 'gno.land/r/gnoswap/router'
W = 'gno.land/r/gnoland/wugnot'
G = 'gno.land/r/gnoswap/gns'
A, B = W + '.wugnot', G + '.GNS'


def digest(n):
    return base64.b64encode(hashlib.sha256(str(n).encode()).digest()).decode()


def call(caller, path, func):
    return {'value': {'__typename': 'MsgCall', 'caller': caller, 'pkg_path': path, 'func': func, 'send': ''}}


def tx(height, index, n, *msgs, success=True):
    return {'hash': digest(n), 'block_height': height, 'index': index,
            'gas_fee': {'amount': 22, 'denom': 'ugnot'}, 'gas_used': 100, 'success': success,
            'messages': list(msgs)}


def sample():
    blocks = [{'height': 100+i, 'chain_id': 'gnoland-1', 'time': f'2026-12-12T00:00:{i:02}Z',
               'num_txs': {0: 2, 23: 1}.get(i, 0)} for i in range(24)]
    send = {'value': {'__typename': 'BankMsgSend', 'from_address': BOB, 'to_address': ALICE, 'amount': '500ugnot'}}
    transactions = [
        tx(123, 0, 0, call(ALICE, W, 'Approve'), call(ALICE, PATH, 'ExactInSwapRoute')),
        tx(100, 1, 1, send, success=False),
        tx(100, 0, 2, call(ALICE, PATH, 'ExactInSwapRoute'), call(ALICE, W, 'Withdraw')),
    ]
    return blocks[::-1], transactions


class Normalize(unittest.TestCase):
    def test_address_checksum(self):
        self.assertTrue(c.address(ALICE))
        self.assertTrue(c.address(BOB))
        for bad in [ALICE[:-1]+'0', ALICE.upper(), ALICE+' ', None, 42, 'g1'+'q'*38]:
            self.assertFalse(c.address(bad))

    def test_amounts(self):
        for plain, atomic in [('1',1000000),('0.000001',1),('234.10',234100000)]:
            self.assertEqual(c.units(plain), atomic)
        for bad in ['0.0','1.0000001','-2','1e1','0','999999999999999','3 ',None,'NaN',True,'١']:
            with self.assertRaises(c.Invalid):
                c.units(bad)

    def test_hash_validation(self):
        h = digest(42)
        self.assertEqual(c.txhash(h), h)
        self.assertEqual(c.txhash(base64.b64decode(h).hex().upper()), h)
        for other in ['','11','bad'+'?'*41,'../'+h,None]:
            with self.assertRaises(c.Invalid):
                c.txhash(other)

    def test_router_before_supporting_messages_and_untrusted_paths(self):
        _, txs = sample()
        self.assertEqual(c.classify(txs[2])['app'], PATH)
        self.assertEqual(c.classify(txs[0])['signer'], ALICE)
        self.assertEqual(c.classify(txs[1])['app'], 'bank.send')
        self.assertEqual(c.classify(txs[1])['to'], ALICE)
        weird = tx(125,0,4,call(ALICE,'gno.land/r/gnoswapx/router','ExactInSwapRoute'))
        self.assertNotEqual(c.classify(weird)['app'], PATH)
        self.assertEqual(c.classify(tx(125,0,5,{'value':None}))['app'], 'other')

    def test_totals_and_no_double_count(self):
        blocks, txs = sample()
        s = c.aggregate('main', blocks, txs)
        self.assertEqual((s['start'],s['height'],s['total']), (100,123,3))
        self.assertEqual((s['successful'],s['failed'],s['wallets']), (2,1,2))
        self.assertEqual(s['fees'], '66')
        self.assertEqual(s['peakHeight'],100)
        self.assertEqual(sum(s['bins']),3)
        self.assertEqual(s['bins'][0],2)
        self.assertEqual(s['bins'][-1],1)
        self.assertEqual(s['apps'][0]['app'],PATH)
        self.assertEqual(s['apps'][0]['count'],2)
        self.assertEqual(s['apps'][0]['wallets'],1)
        self.assertEqual(s['apps'][0]['failed'],0)
        self.assertEqual(s['apps'][1]['failed'],1)
        self.assertEqual(sum(a['count'] for a in s['apps']),3)

    def test_coverage_failures(self):
        for defect in ['duplicate','wrong-network','moved','truncated','hole','fee','index','timestamp']:
            b,t=sample()
            if defect=='duplicate':t[0]['hash']=t[1]['hash']
            if defect=='wrong-network':b[3]['chain_id']='onyx-1'
            if defect=='moved':t[0]['block_height']=1111
            if defect=='truncated':t.pop()
            if defect=='hole':b[3]['height']-=1
            if defect=='fee':t[0]['gas_fee']['amount']=-10
            if defect=='index':t[1]['index']=0
            if defect=='timestamp':b[1]['time']='2024-01-01T00:00:00Z'
            with self.subTest(defect=defect),self.assertRaises(c.Unavailable):
                c.aggregate('main',b,t)

    def test_all_quiet(self):
        b,_=sample()
        for row in b:row['num_txs']=0
        s=c.aggregate('main',b,[])
        self.assertEqual((s['total'],s['apps'],s['peakHeight']),(0,[],None))


class Readback(unittest.TestCase):
    def test_receipt_matches_bytes_in_block(self):
        x = sample()[1][0]
        block = {'header':{'chain_id':'gnoland-1','height':'123','time':'2026-12-12T01:00:00Z'},
                 'data': {'txs':[base64.b64encode(b'0').decode()]}}
        self.assertTrue(c.included('main',x,block))
        self.assertFalse(c.included('onyx',x,block))
        block['data']['txs'][0] = base64.b64encode(b'1').decode()
        self.assertFalse(c.included('main',x,block))

    def test_quote_parser_rejects_error_or_wrong_input(self):
        valid='("1000000" string)\n("4000000" string)\n(undefined)'
        self.assertEqual(c.parse_quote(valid,1000000),4000000)
        for bad in [valid.replace('1000000','9999'),valid.replace('4000000','0'), valid.replace('(undefined)','(error)'),valid+' (1)']:
            with self.assertRaises(c.Unavailable):
                c.parse_quote(bad,1000000)

    def test_configured_network_and_rpc(self):
        for endpoint in ['bad','mainnet','https://invalid.tld/','gnoland-1',None]:
            with self.assertRaises(c.Invalid):
                c.network(endpoint)
        self.assertEqual(c.network('main')['id'],'gnoland-1')
        self.assertEqual(c.network('onyx')['id'],'onyx-1')
        with self.assertRaises(c.Invalid):
            c.account('main','bad')

    def test_generated_route_is_pinned(self):
        route=c.route('GNS')
        self.assertEqual(route,(B,A,B+':'+A+':3000'))
        self.assertEqual(c.route('WUGNOT'),(A,B,A+':'+B+':3000'))
        for asset in ('gnot','PORT','etc',None):
            with self.assertRaises(c.Invalid):c.route(asset)

    def test_amounts_cannot_inject_queries(self):
        with patch.object(c,'rpc') as rpc:
            with self.assertRaises(c.Invalid):c.quote('main','GNS','3")')
            rpc.assert_not_called()

    def test_canonical_receipt_is_bound_to_block(self):
        tx0=sample()[1][0]
        record=c.canonical('main',tx0,'2026-12-12T01:00:00Z')
        self.assertEqual(record['chain'],'gnoland-1')
        self.assertEqual(record['format'],'portleaf.gno.v1')
        self.assertEqual(record['hash'],tx0['hash'])
        self.assertEqual(record['app'],PATH)
        self.assertEqual(record['signer'],ALICE)
        self.assertNotIn('args',json.dumps(record))
        changed=dict(record,fee='109')
        self.assertNotEqual(changed,record)

class Personal(unittest.TestCase):
    def send(self,sender=BOB,recipient=ALICE,amount='123ugnot'):
        return {'value':{'__typename':'BankMsgSend','from_address':sender,'to_address':recipient,'amount':amount}}

    def history(self,rows):
        with patch.object(c,'graph',return_value={'latestBlockHeight':100,'getTransactions':rows}):
            return c.activity('main',ALICE)['entries']

    def test_header_times_match_height_and_network(self):
        row1=tx(100,1,1,self.send())
        row2=tx(100,0,2,self.send())
        row3=tx(98,1,3,self.send())
        source={'latestBlockHeight':100,'getTransactions':[row1,row2,row3]}
        data={'getBlocks':[{'chain_id':'onyx-1','height':98,'time':'2023-11-14T22:13:20.003Z'},
                           {'chain_id':'onyx-1','height':100,'time':'2023-11-14T22:13:27Z'}]}
        with patch.object(c,'graph',side_effect=[source,source,data]) as get:
            result=c.activity('onyx',ALICE,times=True)['entries']
            self.assertEqual([r['blockTimeUtc'] for r in result],[1700000007,1700000007,1700000000])
            query=get.call_args.args[1]
            self.assertNotIn(ALICE,query)
            self.assertEqual(query.count('{height:{eq:'),2)
            self.assertIn('limit:2',query)
            self.assertEqual(get.call_args.kwargs,{'timeout':4})

    def test_header_times_optional_and_atomic(self):
        h={'height':11,'chain_id':'gnoland-1','time':'2023-11-14T22:13:14Z'}
        j=dict(h,height=12,time='2023-11-14T22:13:15Z')
        for bad in [[h],[h,h],[h,dict(j,height=15)],[h,dict(j,chain_id='onyx-1')],
                    [h,dict(j,time='invalid')],[h,dict(j,time=None)],[h,dict(j,time='2023-11-14T21:00:00Z')],
                    [h,dict(j,time='2058-01-01T00:00:00Z')]]:
            rows=[{'height':12},{'height':11}]
            with patch.object(c,'graph',return_value={'getBlocks':bad}):c.add_block_times('main',rows)
            self.assertEqual(rows,[{'height':12},{'height':11}])
        with patch.object(c,'graph',side_effect=c.Unavailable('slow')) as get:
            c.add_block_times('main',rows)
            c.add_block_times('main',[])
            c.add_block_times('main',rows*11)
            self.assertEqual(get.call_count,1)
            self.assertEqual(rows,[{'height':12},{'height':11}])

    def test_direct_flows(self):
        rows=self.history([tx(99,1,1,self.send(),self.send(ALICE,BOB,'111ugnot'),self.send(ALICE,ALICE),
                     self.send(BOB,ALICE,'7other,50ugnot'),call(ALICE,PATH,'ExactInSwapRoute')),
                 tx(99,0,2,self.send(),success=False),tx(98,0,3,call(ALICE,W,'Withdraw'))])
        self.assertEqual(rows[0]['direct'],{'incoming':'173','outgoing':'111'})
        self.assertTrue(rows[0]['swap'])
        for row in rows[1:]:
            self.assertEqual(row['direct'],{'incoming':'0','outgoing':'0'})
            self.assertFalse(row['swap'])

    def test_ignore_other_participants(self):
        stranger='g1gg940l9atwsh2kuvnyukesnfdjkn7msn2avrxx'
        r=self.history([tx(100,0,9,self.send(BOB,stranger),call(BOB,PATH,'ExactOutSwapRoute'),call(ALICE,W,'Withdraw'))])
        self.assertEqual(r[0]['direct'],{'incoming':'0','outgoing':'0'})
        self.assertFalse(r[0]['swap'])

    def test_inconsistent_index(self):
        a,b=tx(100,0,3,self.send()),tx(99,1,4,self.send())
        for rows in [[a,a],[b,a],[a,dict(b,hash=a['hash'])],[dict(a,block_height=101)],
                     [tx(98,1,2,self.send(amount='-8ugnot'))],[tx(98,1,3,self.send(BOB,BOB))]]:
            with self.assertRaises(c.Unavailable):self.history(rows)

    def test_bounded_history_query(self):
        with patch.object(c,'graph',side_effect=[{'latestBlockHeight':130000},
            {'latestBlockHeight':130002,'getTransactions':None}]) as get:
            page=c.activity('onyx',ALICE)
            self.assertEqual(page,{'start':100001,'height':130000,'before':[100001,0],'entries':[]})
            query=get.call_args.args[1]
            self.assertIn('block_height:{gt:100000,lt:130001}',query)
            self.assertIn('typeUrl:{eq:"send"}',query)
            self.assertIn('typeUrl:{eq:"add_package"}',query)

    def test_history_cursor(self):
        with patch.object(c,'graph',return_value={'latestBlockHeight':105,'getTransactions':[tx(100,2,6,self.send())]}) as get:
            page=c.activity('main',ALICE,1,before=[100,3])
            self.assertEqual(page['before'],[100,2])
            self.assertIn('_not:{block_height:{eq:100},index:{gt:2}}',get.call_args.args[1])
            with self.assertRaises(c.Unavailable):c.activity('main',ALICE,1,before=[100,2])
            with self.assertRaises(c.Unavailable):c.activity('main',ALICE,1,before=[100,0])
            for cursor in [[0,0],[-1,1],[True,0],[1,False],['101',1],[1],[],{},[106,0]]:
                with self.assertRaises(c.Invalid):c.activity('main',ALICE,before=cursor)

    def test_watch_window(self):
        with patch.object(c,'graph',return_value={'latestBlockHeight':100,'getTransactions':None}) as get:
            page=c.activity('main',ALICE,since=93)
            self.assertEqual(page['start'],94)
            self.assertIn('block_height:{gt:93,lt:101}',get.call_args.args[1])
            self.assertEqual(c.activity('main',ALICE,since=100)['entries'],[])
