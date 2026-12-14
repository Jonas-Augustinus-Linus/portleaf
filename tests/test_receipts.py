import base64
import hashlib
import unittest
from unittest.mock import patch
from hub import chain as c
from test_chain import ALICE, BOB, call, tx, PATH, A, B


def fill():
    attrs={'prevAddr':ALICE,'input':A,'output':B,'exactAmount':'80000000',
           'resultInputAmount':'80000000','resultOutputAmount':'325390845'}
    return {'pkg_path':PATH+'/v2','type':'ExactInSwap','attrs':[{'key':k,'value':v} for k,v in attrs.items()]}


class Receipts(unittest.TestCase):
    def setUp(self):
        self.row=tx(100,0,1,call(ALICE,PATH,'ExactInSwapRoute'))
        self.raw=b'mock tx'
        self.row['hash']=base64.b64encode(hashlib.sha256(self.raw).digest()).decode()
        self.block={'header':{'chain_id':'gnoland-1','height':'100','time':'2026-12-01T09:21:10Z'},
                    'data':{'txs':[base64.b64encode(self.raw).decode()]}}
        self.delivered={'ResponseBase':{'Events':[fill()],'Error':None},'GasUsed':'100'}
        self.execution={'height':'100','results':{'deliver_tx':[self.delivered]}}

    def read(self):
        def rpc(key,path):
            self.assertEqual(key,'main')
            if path=='/block?height=100':return {'block':self.block}
            if path=='/block_results?height=100':return self.execution
            raise AssertionError(path)
        with patch.object(c,'graph',return_value={'getTransactions':[self.row]}),patch.object(c,'rpc',side_effect=rpc):
            return c.receipt('main',self.row['hash'])

    def test_node_outcome_and_fill(self):
        r=self.read()
        self.assertEqual(r['format'],'portleaf.gno.v3')
        self.assertTrue(all(r['checks'][k] is True for k in ('txHashMatch','executionMatch','gasMatch')))
        self.assertEqual(r['checks']['swap']['out'],'325390845')
        self.assertNotIn('Events',str(r))
        self.assertNotIn('args',str(r))
        self.row['success']=False
        self.delivered['ResponseBase']['Error']={'reason':'not enough'}
        self.assertNotIn('swap',self.read()['checks'])

    def test_storage_locks_releases_and_retained_value(self):
        lock={'@type':'/tm.StorageDepositEvent','pkg_path':PATH,'bytes_delta':'1584','fee_delta':'158400ugnot'}
        release={'@type':'/tm.StorageUnlockEvent','pkg_path':PATH,'bytes_delta':'-91','fee_refund':'9100ugnot','refund_withheld':True}
        # A realm event with a lookalike name carries no native deposit.
        decoy=dict(lock,**{'@type':'/tm.GnoEvent','type':'StorageDepositEvent'})
        self.delivered['ResponseBase']['Events']+=[lock,decoy,dict(lock,bytes_delta='722',fee_delta='72200ugnot'),
            release,dict(release,refund_withheld=False)]
        cks=self.read()['checks']
        self.assertEqual(cks['storage'],dict(locked='230600',unlocked='18200',withheld='9100',addedBytes='2306',removedBytes='182'))
        self.assertEqual(cks['swap']['out'],'325390845')

    def test_storage_missing_or_inconsistent_is_not_zero(self):
        lock={'@type':'/tm.StorageDepositEvent','pkg_path':PATH,'bytes_delta':'12','fee_delta':'1200ugnot'}
        release={'@type':'/tm.StorageUnlockEvent','pkg_path':PATH,'bytes_delta':'-10','fee_refund':'102ugnot'}
        self.assertIsNone(c.storage_events({}))
        self.assertEqual(c.storage_events({'Events':None})['locked'],'0')
        cases=[dict(lock,fee_delta='2abc'),dict(lock,bytes_delta='-12'),dict(lock,bytes_delta=2),
               dict(lock,fee_delta='9223372036854775808ugnot'),dict(lock,fee_delta='035ugnot'),
               release,dict(release,refund_withheld='true'),dict(release,refund_withheld=True,bytes_delta='1')]
        for bad in cases:self.assertIsNone(c.storage_events({'Events':[lock,bad]}))
        self.assertIsNone(c.storage_events({'Error':{},'Events':[lock]}))

    def test_node_mismatch_rejected(self):
        for mutate in ('gas','position','hash','ok','error','height','chain'):
            with self.subTest(mutate=mutate):
                self.setUp()
                if mutate=='gas':self.delivered['GasUsed']='101'
                if mutate=='position':self.execution['results']['deliver_tx']=[]
                if mutate=='hash':self.block['data']['txs'][0]='ew=='
                if mutate=='ok':self.row['success']=False
                if mutate=='error':del self.delivered['ResponseBase']['Error']
                if mutate=='height':self.execution['height']='101'
                if mutate=='chain':self.block['header']['chain_id']='onyx-1'
                with self.assertRaises(c.Unavailable):self.read()

    def test_unrelated_or_ambiguous_fill_ignored(self):
        r=c.summary(self.row)
        for key,bad in [('prevAddr',BOB),('output',A),('input',B),('input','fake.'+A),
                        ('resultInputAmount','001'),('resultOutputAmount','1e6'),('exactAmount','33')]:
            e=fill()
            for a in e['attrs']:
                if a['key']==key:a['value']=bad
            self.assertIsNone(c.swap_fill(r,[e]))
        for batch in [[fill(),fill()],[dict(fill(),pkg_path='evil/'+PATH)],[dict(fill(),type='ExactOutSwap')]]:
            self.assertIsNone(c.swap_fill(r,batch))
