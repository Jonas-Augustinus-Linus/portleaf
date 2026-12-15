"""Bounded public block snapshots for on-demand drill-down. No address history is cached."""
from collections import Counter, OrderedDict
import threading
import time

from . import chain
from .transport import Invalid, Unavailable


class Activity:
    PAGE=8

    def __init__(self,clock=time.monotonic):
        self.clock=clock
        self.lock=threading.Lock()
        self.recent=OrderedDict()

    def _prune(self):
        while self.recent:
            stamp,_=next(iter(self.recent.values()))
            if len(self.recent)<=24 and self.clock()-stamp<=420:
                break
            self.recent.popitem(last=False)

    def index(self,key,count):
        return self.retain(key,count,chain.pulse(key,count,details=True))

    def retain(self,key,count,data):
        if '_records' not in data:
            return data
        if len(data['_records'])>4500:
            raise Unavailable('limit')
        ident=(key,count,data['height'])
        with self.lock:
            self.recent[ident]=(self.clock(),data)
            self.recent.move_to_end(ident)
            self._prune()
        result={k:v for k,v in data.items() if k!='_records'}
        result['apps']=data['apps'][:12]
        return result

    def detail(self,body):
        key=body.get('chain')
        chain.network(key)
        count=body.get('blocks')
        height=body.get('height')
        slot=body.get('slot',-1)
        app=body.get('app',-1)
        page=body.get('page',0)
        failed=body.get('failed',False)
        if any(type(v) is not int for v in (count,height,slot,app,page)) or type(failed) is not bool or \
            count not in (240,1440) or not count<=height<10**15 or not -1<=slot<24 or not -1<=app<4500 or not 0<=page<=562:
            raise Invalid('range')
        with self.lock:
            self._prune()
            record=self.recent.get((key,count,height))
            if not record:raise Unavailable('stale')
            d=record[1]
        if app>=len(d['apps']):raise Invalid('application')
        group=d['apps'][app]['app'] if app>=0 else None
        first=d['start'] if slot<0 else d['start']+slot*(count//24)
        last=d['height'] if slot<0 else first+count//24-1
        selected=[r for r in d['_records'] if (slot<0 or r['slot']==slot) and
                  (group is None or r['app']==group)]
        failures=sum(int(not r['ok']) for r in selected)
        rows=[r for r in selected if not failed or not r['ok']]
        actions=Counter(r['action'] for r in rows)
        groups=Counter(r['app'] for r in rows)
        indexes={a['app']:i for i,a in enumerate(d['apps'])}
        begin=page*self.PAGE
        return {'chain':d['chain'],'height':height,'start':first,'end':last,'slot':slot,'app':group,
            'first':rows[-1]['time'] if rows else None,'last':rows[0]['time'] if rows else None,
            'size':len(selected),'count':len(rows),'failed':failures,'page':page,
            'wallets':len({r['signer'] for r in rows if r['signer']}),
            'fees':str(sum(int(r['fee']) for r in rows)),'gas':str(sum(r['gas'] for r in rows)),
            'bankSent':str(sum(int(r['send']) for r in rows)),
            'apps':[{'name':name,'count':n,'key':indexes[name]} for name,n in groups.most_common(6)],
            'actions':[{'name':name,'count':n} for name,n in actions.most_common(6)],
            'entries':rows[begin:begin+self.PAGE],'more':len(rows)>begin+self.PAGE}
