"""Local test transport for tests/telegram.cjs. Only stdin simulates private messages."""
import json
import os
import sys
import tempfile
import threading
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from gateway import make_gateway
from hub import chain, markets, bridge

address='g1dntglm6rhslff3h834rxe6g9sj5xwnyfcnp6ct'
tx_hash=chain.txhash('ab'*32)
tx={'action':'Send','app':'bank.send','chain':'gnoland-1','to':address,'coins':'1230045ugnot','fee':'500','ok':True,
    'height':201,'index':0,'hash':tx_hash,'messages':1,'gas':42100,'checks':{'txHashMatch':True,'gasMatch':True,'executionMatch':True,
      'storage':{'locked':'18400','unlocked':'3800','withheld':'1800','addedBytes':'184','removedBytes':'38'}},
    'format':'portleaf.gno.v3','blockTime':'2026-12-12T10:30:45Z'}
height=200
price='1600'
inbox=[]
chain.activity=lambda key,who,limit=1,**kw:{'height':height,'entries':[tx] if height>=201 else []}
chain.receipt=lambda key,h:tx if key=='main' and h==tx_hash else None
chain.account=lambda key,who,**kw:{'chain':'gnoland-1','address':who,'height':height,'wugnot':'1200','gnot':'1100001','gns':'0','activity':chain.activity(key,who)}
chain.pulse=lambda key,count,**kw:{'chain':'gnoland-1','height':height,'total':11,'wallets':4,'apps':[]}
with tempfile.TemporaryDirectory() as temp:
    native=8189 if os.getenv('TEST_LOCAL_DEV')=='1' else 1
    app=make_gateway(port=0,storage=temp,native_port=native,lab_port=1)
    alerts=app.alerts
    paused=True
    alerts.bridge_source=lambda:{'time':int(alerts.clock()),'chain':'gnoland-1','height':height,
        'routes':[{'token':token,'route':parts[0],'paused':{'sends':paused,'credits':False,'payouts':False}}
                  for token,parts in bridge.ROUTES.items()]}
    markets.alert_prices=lambda:{'rows':[{'ticker':'GNOT','currency':iso,'price':sample,'stale':False,
        'updated':int(alerts.clock()),'heartbeat':3600} for iso,sample in [('usd',price),('jpy','275012.4')]]}
    alerts.username='PortleafMockBot'
    alerts._call=lambda *args,**kwargs: (_ for _ in ()).throw(RuntimeError('remote disabled'))
    alerts.send=lambda chat,text:inbox.append(text) if chat==77 else None
    threading.Thread(target=app.serve_forever,daemon=True).start()
    print(json.dumps({'port':app.server_port}),flush=True)
    try:
        for s in sys.stdin:
            request=json.loads(s)
            if request.get('close'):break
            if 'text' in request:
                alerts.message({'text':request['text'],'from':{'id':77,'is_bot':False},
                  'chat':{'id':77,'type':request.get('type','private')}})
            if request.get('poll'):
                height=request.get('height',height)
                price=request.get('price',price)
                paused=request.get('paused',paused)
                alerts.poll()
            print(json.dumps(inbox),flush=True)
            inbox.clear()
    finally:
        app.shutdown()
        app.server_close()
        alerts.close()
