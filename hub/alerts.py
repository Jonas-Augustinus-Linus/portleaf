"""Private, opt-in notifications. This module has no wallet, signing or broadcast interface."""
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import threading
import time
from decimal import Decimal

from . import chain, markets, bridge
from .alert_text import LANGS, notice, quantity, txt
from .transport import Invalid, Unavailable, fetch


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


class Alerts:
    def __init__(self, directory, clock=time.time):
        self.clock=clock
        self.username=''
        self._token=None
        self.bridge_source=bridge.snapshot
        self.dev_receipt=None
        self.dev_invoice=None
        self.lock=threading.RLock()
        self.pending={}
        self.stopped=threading.Event()
        self.offset=0
        self.db=sqlite3.connect(str(Path(directory)/'alerts.sqlite3'),check_same_thread=False,timeout=4)
        self.db.row_factory=sqlite3.Row
        self.db.execute('pragma secure_delete=ON')
        self.db.execute('''create table if not exists linked(
            sid text primary key,chat integer not null unique,
            options text not null, cursor integer not null, crossing integer,
            revision integer not null default 0, last_manual integer not null default 0)''')
        self.db.execute('create table if not exists bridge_seen (sid text primary key,height integer not null,flags text not null)')
        self.db.execute('create table if not exists updates (id integer primary key,seen integer not null)')
        self.db.execute('''create table if not exists bills (
            entry integer primary key autoincrement,sid text not null,ident integer not null,
            ref text not null,expires integer not null,unique(sid,ref))''')
        self.db.commit()

    def close(self):
        self.stopped.set()
        with self.lock:
            self.db.close()

    def _call(self,action,params,timeout=12):
        if action not in ('getMe','getWebhookInfo','getUpdates','sendMessage') or not self._token:
            raise Unavailable('bot')
        result=fetch('https://api.telegram.org/bot'+self._token+'/'+action,params,timeout=timeout,limit=1024*1024)
        if result.get('ok') is not True:
            raise Unavailable('bot')
        return result['result']

    def send(self,chat,body):
        if type(chat) is not int or chat<=0 or not body:
            raise Invalid('chat')
        result=self._call('sendMessage',{'chat_id':chat,'text':body[:3600],
            'link_preview_options':{'is_disabled':True},'protect_content':True})
        if result['chat']['id']!=chat:
            raise Unavailable('telegram')

    def start(self,credential):
        if credential and Path(credential).is_file():
            raw=Path(credential).read_text().strip()
            if not re.fullmatch(r'[0-9]{6,15}:[a-zA-Z0-9_-]{30,100}',raw):
                return
            self._token=raw
            threading.Thread(target=self._listen,daemon=True,name='telegram').start()
            threading.Thread(target=self._notifications,daemon=True,name='notices').start()

    def _listen(self):
        while not self.stopped.is_set():
            try:
                user=self._call('getMe',{})
                if user.get('is_bot') is not True or self._call('getWebhookInfo',{}).get('url'):
                    return
                if not re.fullmatch('[a-zA-Z0-9_]{5,32}',user['username']):
                    return
                with self.lock:
                    self.username=user['username']
                    row=self.db.execute('select seen from updates where id=?',(user['id'],)).fetchone()
                    self.offset=row['seen'] if row else 0
                while not self.stopped.is_set():
                    entries=self._call('getUpdates',{'offset':self.offset,'timeout':22,'limit':15,'allowed_updates':['message']},timeout=32)
                    for item in entries:
                        if item['update_id']<self.offset:
                            continue
                        # Advance even on unsupported commands. Never repeat outbound messages on restart.
                        self.offset=item['update_id']+1
                        with self.lock,self.db:
                            self.db.execute('insert or replace into updates values(?,?)',(user['id'],self.offset))
                        try:
                            self.message(item.get('message') or {})
                        except Exception:
                            pass
            except Exception:
                # No upstream exceptions or token-bearing URLs in service logs.
                self.username=''
                self.stopped.wait(20)

    def _notifications(self):
        while not self.stopped.is_set():
            if self.username:
                try:self.poll()
                except Exception:pass
            self.stopped.wait(100)

    def _require(self):
        if not self.username:
            raise Unavailable('bot_offline')

    def _prune(self):
        self.pending={k:r for k,r in self.pending.items() if r['expires']>self.clock()}

    def _linked(self,sid):
        return self.db.execute('select * from linked where sid=?',(sid,)).fetchone()

    def status(self,sid):
        with self.lock:
            self._prune()
            row=self._linked(sid)
            entry=self.pending.get(sid,{})
            bills=[{'id':p['ident'],'reference':p['ref']} for p in
                   self.db.execute('select ident,ref from bills where sid=? order by entry',(sid,))] if row else []
            return {'ready':bool(self.username),'bot':self.username,'linked':bool(row),'bills':bills,
                    'pending':bool(entry.get('chat')),'expires':entry.get('expires'),
                    'settings':json.loads(row['options']) if row else None}

    def pair(self,sid,lang='en'):
        self._require()
        if lang not in LANGS:raise Invalid('language')
        with self.lock:
            self._prune()
            if self._linked(sid) or len(self.pending)>=192:
                raise Invalid('pair')
            code=secrets.token_urlsafe(24)
            expiry=int(self.clock())+300
            self.pending[sid]={'token':digest(code),'expires':expiry,'attempts':0,'lang':lang}
            return {'code':code,'bot':self.username,'expires':expiry}

    def confirm(self,sid,pin):
        self._require()
        with self.lock:
            self._prune()
            record=self.pending.get(sid)
            if not record or not record.get('pin'):
                raise Invalid('pin')
            record['attempts']+=1
            if not isinstance(pin,str) or not re.fullmatch('[0-9]{6}',pin) or \
               not hmac.compare_digest(digest(pin),record['pin']):
                if record['attempts']>=5:
                    self.pending.pop(sid,None)
                raise Invalid('pin')
            self.pending.pop(sid,None)
            try:
                with self.db:
                    self.db.execute('insert into linked(sid,chat,options,cursor) values(?,?,?,0)',
                        (sid,record['chat'],json.dumps({'watch':False,'price':'','bridge':False,'lang':record['lang'],'chain':'main'})))
            except sqlite3.IntegrityError:
                raise Invalid('pair') from None
            return self.status(sid)

    def unlink(self,sid):
        with self.lock,self.db:
            self.pending.pop(sid,None)
            self.db.execute('delete from bills where sid=?',(sid,))
            self.db.execute('delete from bridge_seen where sid=?',(sid,))
            self.db.execute('delete from linked where sid=?',(sid,))
        return self.status(sid)

    def message(self,body):
        actor=body.get('from') or {}
        room=body.get('chat') or {}
        who=room.get('id')
        if room.get('type')!='private' or type(who) is not int or who<1 or actor.get('id')!=who or \
           actor.get('is_bot') is not False or body.get('forward_origin') or body.get('via_bot'):
            return
        text=body.get('text','')
        if not isinstance(text,str) or len(text)>128:return
        default_lang=str(actor.get('language_code','en')).split('-')[0]
        if default_lang not in LANGS:default_lang='en'
        with self.lock:
            self._prune()
            linked=self.db.execute('select * from linked where chat=?',(who,)).fetchone()
            if text=='/stop':
                self.pending={k:r for k,r in self.pending.items() if r.get('chat')!=who}
                if linked:
                    self.unlink(linked['sid'])
                    self.send(who,'Portleaf · '+txt(json.loads(linked['options'])['lang'],'stop'))
                return
            if re.fullmatch('/start [A-Za-z0-9_-]{32}',text):
                if linked:
                    self.send(who,'Portleaf · '+txt(json.loads(linked['options'])['lang'],'connected'))
                    return
                key=digest(text[7:])
                entry=next((v for v in self.pending.values() if hmac.compare_digest(v['token'],key)),None)
                if not entry or entry.get('chat'):return
                pin='%06d'%secrets.randbelow(1000000)
                entry.update(chat=who,pin=digest(pin),token='')
                self.send(who,'Portleaf · '+txt(entry['lang'],'pin')+'\n'+pin)
                return
            if not linked:
                if text in ('/start','/help'):
                    self.send(who,'Portleaf · '+txt(default_lang,'link'))
                return
            sid=linked['sid']
            opt=json.loads(linked['options'])
        lang=opt.get('lang','en')
        key=opt.get('chain','main')
        if text not in ('/start','/help','/price','/last','/balance','/chain','/bridge'):return
        try:
            if text=='/bridge':
                response=self._bridge_message(lang,self._bridge_read())
            elif text=='/price':
                currency=opt.get('currency','usd')
                rows=[r for r in markets.alert_prices()['rows'] if r.get('currency','usd')==currency]
                if not rows:raise Unavailable('price')
                lines=[txt(lang,'price')]
                for row in rows:
                    price=txt(lang,'delayed') if row['stale'] else row['price']
                    stamp=time.strftime('%Y-%m-%d %H:%M:%S UTC',time.gmtime(row['updated']))
                    lines.extend([row['ticker']+' / '+currency.upper()+'  '+price, 'CoinGecko · '+stamp])
                response='\n'.join(lines)
            elif text=='/chain':
                p=chain.pulse(key,240)
                response='%s · #%s\n240 %s · %s %s · %s %s'%(p['chain'],p['height'],txt(lang,'blocks'),p['total'],txt(lang,'tx'),p['wallets'],txt(lang,'addresses'))
                if p['apps']:
                    top=p['apps'][0]
                    app=top['app'] if re.fullmatch('[A-Za-z0-9_./-]{1,150}',top['app']) else 'Gno'
                    response+='\n1 · '+app+' · '+str(top['count'])
            elif text in ('/last','/balance'):
                if not opt.get('watch'):
                    response=txt(lang,'enable')
                elif text=='/balance':
                    r=chain.account(key,opt['address'])
                    def line(asset):
                        n=r.get(asset)
                        return asset.upper()+'  '+quantity(n)
                    response=r['chain']+' · #'+str(r['height'])+'\n'+'\n'.join(line(a) for a in ('gnot','wugnot','gns'))
                else:
                    active=chain.activity(key,opt['address'],1)['entries']
                    response=notice(chain.receipt(key,active[0]['hash']),lang,opt['address']) if active else txt(lang,'results')
            else:
                response='Portleaf\n'+'\n'.join('/'+cmd+' · '+txt(lang,name) for cmd,name in
                       [('last','last'),('balance','balance'),('chain','activity'),('price','price'),('stop','unlink')])+'\n/bridge · Gno ↔ Solana'
        except Exception:
            response=txt(lang,'unavailable')
        with self.lock:
            current=self._linked(sid)
            if current and current['revision']==linked['revision'] and current['chat']==who:
                self.send(who,response)


    def configure(self,sid,data):
        self._require()
        with self.lock:
            linked=self._linked(sid)
            if not linked:raise Invalid('pair')
        key=data.get('chain')
        chain.network(key)
        who=data.get('address','')
        watch=data.get('watch')
        bridge_watch=data.get('bridge',False)
        if type(bridge_watch) is not bool:raise Invalid('options')
        price=data.get('price','')
        currency=data.get('currency','usd')
        if currency not in markets.CURRENCIES:raise Invalid('price')
        threshold=data.get('threshold','')
        direction=data.get('direction')
        lang=data.get('lang')
        if type(watch) is not bool or not isinstance(who,str) or ((watch or who) and not chain.address(who)):
            raise Invalid('address')
        if lang not in LANGS or direction not in ('above','below'):
            raise Invalid('options')
        if not isinstance(price,str) or not isinstance(threshold,str):
            raise Invalid('price')
        if price and (price != 'GNOT' or not re.fullmatch(r'[0-9]{1,10}(\.[0-9]{1,8})?',threshold) or
                      Decimal(threshold)<=0):
            raise Invalid('price')
        opts={'chain':key,'address':who if watch else '','watch':watch,'lang':lang,'price':price,'bridge':bridge_watch,
              'threshold':threshold if price else '','direction':direction,'currency':currency}
        prior=json.loads(linked['options'])
        same_watch=watch and prior.get('watch') and prior.get('address')==who and key==prior.get('chain')
        # A threshold in a different unit needs a new baseline. Old records were always in USD.
        same_price=bool(price) and prior.get('currency','usd')==currency and all(
            prior.get(k)==opts[k] for k in ('price','threshold','direction'))
        cursor=chain.activity(key,who,1)['height'] if watch and not same_watch else 0
        with self.lock,self.db:
            updated=self.db.execute('update linked set options=?,cursor=case when ? then cursor else ? end,'
                'crossing=case when ? then crossing else null end,revision=revision+1 where sid=? and chat=? and revision=?',
                (json.dumps(opts),bool(same_watch),cursor,same_price,sid,linked['chat'],linked['revision']))
            if not updated.rowcount:raise Invalid('pair')
            if not (bridge_watch and prior.get('bridge')):
                self.db.execute('delete from bridge_seen where sid=?',(sid,))
        return self.status(sid)

    def follow(self,sid,data,owner):
        """The gateway verifies the issuing test wallet before any new subscription."""
        ident,ref,enable=data.get('id'),data.get('reference'),data.get('enabled')
        if type(ident) is not int or not 1<=ident<10**12 or not isinstance(ref,str) or \
           not re.fullmatch('[0-9a-f]{64}',ref) or type(enable) is not bool:raise Invalid('request')
        with self.lock,self.db:
            linked=self._linked(sid)
            if not linked:raise Invalid('pair')
            if not enable:
                self.db.execute('delete from bills where sid=? and ident=? and ref=?',(sid,ident,ref))
                return {'enabled':False}
            self._require()
        ticket=owner(ident)
        if not ticket or ticket['id']!=ident or ticket['reference']!=ref or ticket['status']!='open' or \
           type(ticket['expires']) is not int or not self.clock()<ticket['expires']<=self.clock()+8*86400:
            raise Invalid('mismatch')
        with self.lock,self.db:
            if not self._active(linked):raise Invalid('pair')
            if self.db.execute('select 1 from bills where sid=? and ref=?',(sid,ref)).fetchone():
                return {'enabled':True}
            if self.db.execute('select count(*) from bills where sid=?',(sid,)).fetchone()[0]>=12:
                raise Invalid('rate')
            self.db.execute('insert into bills(sid,ident,ref,expires) values(?,?,?,?)',(sid,ident,ref,ticket['expires']))
        return {'enabled':True}

    def _bills(self):
        if not self.dev_receipt or not self.dev_invoice:return
        with self.lock,self.db:
            self.db.execute('delete from bills where expires < ?',(int(self.clock())-86400,))
            requests=self.db.execute('select entry,sid,ident,ref from bills order by entry').fetchall()
        for item in requests:
            if self.stopped.is_set():return
            try:
                ticket=self.dev_invoice(item['ident'])
                matches=ticket['id']==item['ident'] and ticket['reference']==item['ref']
                if matches and ticket['status']=='open':continue
                if matches and ticket['status'] not in ('paid','expired','cancelled'):continue
                receipt=self.dev_receipt(item['ident'],item['ref']) if matches and ticket['status']=='paid' else None
                if receipt and (receipt['chain']!='dev' or receipt['action']!='Pay' or not receipt['ok'] or
                   receipt['height']!=ticket['height'] or receipt['coins']!=ticket['ugnot']+'ugnot'):
                    raise Unavailable('mismatch')
                with self.lock:
                    # Consume before sending to prevent duplicate messages on a restart or timeout.
                    with self.db:
                        removed=self.db.execute('delete from bills where entry=? and sid=?',(item['entry'],item['sid']))
                    linked=self._linked(item['sid'])
                    if not removed.rowcount or not linked or not receipt:continue
                    lang=json.loads(linked['options']).get('lang','en')
                    self.send(linked['chat'],'Portleaf · dev #'+str(item['ident'])+'\n'+notice(receipt,lang))
            except (Invalid,Unavailable,KeyError,IndexError,ValueError,TypeError,OSError):
                continue

    def manual(self,sid,data):
        self._require()
        with self.lock:
            row=self._linked(sid)
            if not row:raise Invalid('pair')
            if row['last_manual']>self.clock()-12:raise Invalid('slow')
        key=data.get('chain')
        if key=='dev' and self.dev_receipt:
            tx=self.dev_receipt(data.get('id'),data.get('reference'))
            if tx['hash']!=chain.txhash(data.get('hash')):raise Invalid('mismatch')
        else:
            chain.network(key)
            tx=chain.receipt(key,chain.txhash(data.get('hash')))
        with self.lock,self.db:
            current=self._linked(sid)
            if not current or current['chat']!=row['chat'] or current['last_manual']>self.clock()-12:
                raise Invalid('pair')
            settings=json.loads(current['options'])
            self.send(row['chat'],notice(tx,settings.get('lang','en'),settings.get('address')))
            self.db.execute('update linked set last_manual=? where sid=?',(int(self.clock()),sid))
        return {'sent':True}

    def _active(self,row):
        current=self._linked(row['sid'])
        return current and current['chat']==row['chat'] and current['revision']==row['revision']

    def _watch(self,row,opt):
        key=opt['chain']
        current=chain.activity(key,opt['address'],20,since=row['cursor'])
        if current['height']<=row['cursor']:return
        fresh=[e for e in current['entries'] if row['cursor']<e['height']<=current['height']]
        notes=[]
        for item in fresh[:3]:
            # Fetch delivery data from the node. Never advance past a mismatch.
            receipt=chain.receipt(key,item['hash'])
            if receipt['height']!=item['height'] or receipt['hash']!=item['hash'] or receipt['ok']!=item['ok'] or \
                receipt['chain']!=chain.network(key)['id']:raise Unavailable('mismatch')
            notes.append(notice(receipt,opt['lang'],opt['address']))
        with self.lock,self.db:
            if not self._active(row) or self._linked(row['sid'])['cursor']!=row['cursor']:return
            if notes:
                if len(fresh)>3:notes.append(txt(opt['lang'],'short')+' · Portleaf')
                self.send(row['chat'],'\n\n'.join(notes))
            self.db.execute('update linked set cursor=? where sid=?',(current['height'],row['sid']))

    def _price(self,row,opt,prices):
        currency=opt.get('currency','usd')
        tick=prices.get((opt['price'],currency))
        if not tick or tick['stale'] or not -15<=self.clock()-tick['updated']<=tick['heartbeat']:return
        now=Decimal(tick['price'])
        target=Decimal(opt['threshold'])
        high=opt['direction']=='above'
        crossed=int(now>=target if high else now<=target)
        with self.lock,self.db:
            if not self._active(row):return
            if crossed==1 and row['crossing']==0:
                self.send(row['chat'],'Portleaf · Gno.land · CoinGecko\n%s / %s  %s %s %s\n%s UTC'%(
                    opt['price'],currency.upper(),now,'≥' if high else '≤',target,time.strftime('%Y-%m-%d %H:%M:%S',time.gmtime(tick['updated']))))
            self.db.execute('update linked set crossing=? where sid=?',(crossed,row['sid']))

    def _bridge_read(self):
        snapshot=self.bridge_source()
        stamp=snapshot['time']
        h=snapshot['height']
        if snapshot.get('cachedStale') or snapshot['chain']!='gnoland-1' or type(h) is not int or h<=0 or \
           type(stamp) is not int or not -10<=self.clock()-stamp<=120:
            raise Unavailable('stale')
        flags={}
        routes=snapshot['routes']
        if len(routes)!=len(bridge.ROUTES):raise Unavailable('bridge')
        for token,row in zip(bridge.ROUTES,routes):
            if row['token']!=token or row['route']!=bridge.ROUTES[token][0]:raise Unavailable('bridge')
            for stage in bridge.STAGES:
                state=row['paused'][stage]
                if type(state) is not bool:raise Unavailable('bridge')
                flags[token+' '+stage]=state
        return h,stamp,flags

    @staticmethod
    def _bridge_message(lang,view,previous=None):
        height,stamp,flags=view
        lines=['Portleaf · Gno ↔ Solana',txt(lang,'bridgeChanged' if previous else 'bridgeTitle')+
               ' · gnoland-1 #'+str(height),time.strftime('%Y-%m-%d %H:%M:%S UTC',time.gmtime(stamp))]
        for key,paused in flags.items():
            if previous and previous.get(key)==paused:continue
            token,stage=key.split()
            lines.append(token+' · '+txt(lang,stage)+' · '+txt(lang,'pause' if paused else 'noPause'))
        return '\n'.join(lines)

    def _bridge_watch(self,row,lang,view):
        height,stamp,flags=view
        with self.lock:
            if not self._active(row) or not -10<=self.clock()-stamp<=120:return
            old=self.db.execute('select height,flags from bridge_seen where sid=?',(row['sid'],)).fetchone()
            if old and height<=old['height']:return
            previous=json.loads(old['flags']) if old else None
            # Advance before delivery. A network timeout cannot safely be retried.
            with self.db:
                self.db.execute('insert or replace into bridge_seen values(?,?,?)',
                                (row['sid'],height,json.dumps(flags)))
            if previous and flags!=previous:
                self.send(row['chat'],self._bridge_message(lang,view,previous))

    def poll(self):
        self._bills()
        with self.lock:rows=self.db.execute('select * from linked').fetchall()
        prices=None
        route_view=None
        for row in rows:
            opt=json.loads(row['options'])
            if opt.get('watch'):
                try:self._watch(row,opt)
                except (Invalid,Unavailable,ValueError,KeyError,TypeError):pass
            if opt.get('price'):
                try:
                    if prices is None:
                        prices={}
                        prices={(r['ticker'],r.get('currency','usd')):r for r in markets.alert_prices()['rows']}
                    self._price(row,opt,prices)
                except (Invalid,Unavailable,ValueError,KeyError,TypeError):pass
            if opt.get('bridge'):
                try:
                    if route_view is None:
                        route_view=False
                        route_view=self._bridge_read()
                    if route_view:self._bridge_watch(row,opt['lang'],route_view)
                except (Invalid,Unavailable,ValueError,KeyError,TypeError):pass
