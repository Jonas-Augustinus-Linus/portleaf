import copy
import time
import unittest
from unittest.mock import patch
from hub import bridge as b
from hub.transport import Unavailable


def vector(kind, values):
    return '(slice['+','.join('('+str(v).lower()+' '+kind+')' for v in values)+'] []'+kind+')'


def counters(*values):
    return '\n'.join('('+str(v)+' int64)' for v in values)


def accounts():
    rows=[]
    for token,(_,mint,_) in b.ROUTES.items():
        info={'mintAuthority':mint,'supply':'999999' if token=='GNOT' else '0','isInitialized':True,'decimals':6,
              'extensions':[{'extension':'tokenMetadata','state':{'mint':mint}}]}
        rows.append({'owner':b.TOKEN_2022,'executable':False,'data':{'program':'spl-token-2022',
            'parsed':{'type':'mint','info':info}}})
    return {'context':{'slot':78},'value':rows}


class BridgeTests(unittest.TestCase):
    def setUp(self):
        self.now=int(time.time())
        self.reply={'flags':vector('bool',[True,True,True,False,False,True,False,False,True])}
        for token in b.ROUTES:
            locked=1000000 if token=='GNOT' else 0
            self.reply[token,'identity']=vector('bool',[True,True])
            self.reply[token,'state']=vector('int64',[locked,locked,b.DOMAIN,5,10,1000,222])
            self.reply[token,'counters']=counters(locked+200,200,1 if locked else 0,0,0)
        self.sol={'getMultipleAccounts':accounts(),'getBlockTime':self.now-6,'getGenesisHash':b.SOL_MAINNET}
        self.log=[]
        self.expressions={v:k for k,v in b._expressions().items()}
        def query(chain,path,expr,height):
            self.assertEqual((chain,path,height),('main','vm/qeval',20))
            self.log.append(expr)
            return self.reply[self.expressions[expr]]
        def fetch(host,payload,**kwargs):
            self.assertEqual(host,b.SOL_RPC)
            if payload['method']=='getMultipleAccounts':
                self.assertEqual(payload['params'],[[r[1] for r in b.ROUTES.values()],
                                 {'encoding':'jsonParsed','commitment':'finalized'}])
            if payload['method']=='getBlockTime':self.assertEqual(payload['params'],[78])
            return {'jsonrpc':'2.0','id':1,'result':self.sol[payload['method']]}
        self.head=dict(height=20,chain='gnoland-1',time=self.now)
        self.enterContext(patch.object(b.chain,'query',side_effect=query))
        self.enterContext(patch.object(b.chain,'tip',return_value=self.head))
        self.enterContext(patch.object(b,'fetch',side_effect=fetch))

    def test_both_sides(self):
        data=b.snapshot()
        self.assertEqual(data['solana'],{'slot':78,'time':self.now-6})
        self.assertCountEqual(self.log,self.expressions.keys())
        self.assertIn('9c79e6474d5e4cb2e1bb479df49c8d7c0244af0bb1cf452aa573386632894895',
                      b._expressions()['GNOT','identity'])
        g,s=data['routes']
        self.assertEqual(g['paused'],dict(sends=True,credits=False,payouts=False))
        self.assertEqual(s['paused'],dict(sends=False,credits=False,payouts=True))
        self.assertEqual([g['locked'],g['expected'],g['supply']],['1000000','999999','999999'])
        self.assertEqual(s['supply'],'0')

    def test_distinct_amounts_and_supply_lag(self):
        self.sol['getMultipleAccounts']['value'][0]['data']['parsed']['info']['supply']='1'
        self.reply['GNOT','counters']=counters(1000000,0,100,10,5)
        row=b.snapshot()['routes'][0]
        self.assertEqual((row['expected'],row['supply']),('999895','1'))

    def test_bad_route(self):
        for key,value in [('flags',vector('bool',[False]+[True]*8)),('flags',vector('bool',[True,False]+[True]*7)),
                 (('GNOT','state'),vector('int64',[1000000,1000000,123,5,10,1000,222])),
                 (('BUBBLE','identity'),vector('bool',[False,True])),
                 (('GNOT','identity'),vector('bool',[True,False])),
                 (('GNOT','counters'),counters(1000000,5,0,0,0)),
                 (('GNOT','counters'),counters(1000000,0,1000001,0,0))]:
            with self.subTest(key=key),self.assertRaises(Unavailable):
                b._decode({**self.reply,key:value})
        self.head['chain']='onyx-1'
        with self.assertRaises(Unavailable):b.snapshot()
        self.head['chain']='gnoland-1'
        self.head['time']-=200
        with self.assertRaises(Unavailable):b.snapshot()

    def test_invalid_scalar(self):
        for value in ['01','-3','8.9','18446744073709551616','1 uint64','a','2 int64),(2']:
            with self.subTest(value=value),self.assertRaises(Unavailable):
                b._read(vector('int64',[value]),1)
        with self.assertRaises(Unavailable):b._read(vector('bool',['true','false',1]),3,'bool')

    def test_sol_unavailable_keeps_gno_records(self):
        for change in [{'getBlockTime':self.now-900},{'getGenesisHash':'another network'},
                       {'getMultipleAccounts':None},{'getBlockTime':None}]:
            with self.subTest(change=change),patch.dict(self.sol,change):
                result=b.snapshot()
                self.assertIsNone(result['solana'])
                self.assertTrue(all(r['supply'] is None for r in result['routes']))
                self.assertTrue(result['routes'][0]['paused']['sends'])
        with patch.object(b,'fetch',side_effect=Unavailable()):
            self.assertIsNone(b.snapshot()['solana'])

    def test_invalid_mint(self):
        for key,value in [('supply','-1'),('supply',1),('supply',str(2**64)),('decimals',9),('extensions',[]),
                          ('mintAuthority','fake'),('isInitialized',False)]:
            v=copy.deepcopy(self.sol)
            v['getMultipleAccounts']['value'][0]['data']['parsed']['info'][key]=value
            with self.subTest(key=key),patch.dict(self.sol,v):
                self.assertIsNone(b.snapshot()['solana'])
        self.sol['getMultipleAccounts']['value'].reverse()
        self.assertIsNone(b.snapshot()['solana'])

    def test_protocol(self):
        for response in [{'jsonrpc':'2.0','id':True,'result':1},{'jsonrpc':'2.0','id':1,'error':{'code':-1}},
                         {'jsonrpc':'2.0','id':2,'result':1}]:
            with patch.object(b,'fetch',return_value=response),self.assertRaises(Unavailable):
                b._sol_call('getGenesisHash',[])

