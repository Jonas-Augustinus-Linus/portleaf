"""Development ledger for the private native demo. It has no public-chain signer."""
import base64
import hashlib
import json
import re
import secrets

from port import DevNode, ID, Problem, MAX_BYTES, check_file

REF = re.compile("[a-f0-9]{64}")


def canonical_id(value):
    if type(value) is not int or not 0 < value < 10**12:
        raise Problem("request")
    return str(value)


class NativeNode(DevNode):
    folder = "native"
    realm = "gno.land/r/demo/portleaf/v1"

    def state(self, who):
        data = json.loads(self.render("info"))
        if data.get("chain") != "dev" or data.get("version") != 1:
            raise Problem("network")
        data.update(address=who,realm=self.realm,limit=MAX_BYTES,persistent=bool(getattr(self,'ledger',None)))
        if who:
            data["balance"] = self.render("balance/" + who)
            data["created"] = self.listing(who,"received",0)
            data["paid"] = self.listing(who,"sent",0)
            data["owned"] = self.listing(who,"files",0)
        return data

    def listing(self, who, kind, page):
        if not who or kind not in ("sent","received","files") or type(page) is not int or not 0<=page<=10**8:
            raise Problem("request")
        path = "mine/"+who if kind=="files" else "payments/"+who+"/"+kind
        return json.loads(self.render(path+"/"+str(page)))

    def open_account(self):
        with self.lock:
            who=self._key()
            self._tx(self.treasury, "send", ["-to",who,"-send","1000000000ugnot"])
            return who

    def document(self, who, name, mime, raw, ident="", expected=0):
        if len(raw)>12288:
            return self.store(who,name,mime,raw,ident,expected)
        check_file(name,mime,raw)
        if not who or type(expected) is not int or not 0<=expected<2147483647:
            raise Problem("file")
        with self.lock:
            if ident:
                current=self.manifest(ident,0)
                if not current or current["owner"]!=who or expected!=current["revision"]:
                    raise Problem("conflict")
            elif ident=="" and expected==0:
                ident=secrets.token_hex(16)
            else:
                raise Problem("file")
            receipt=self._call(who,"Save",ident,expected,name,mime,base64.b64encode(raw).decode())
            info,data=self.read_file(ident,expected+1)
            if data!=raw or info["owner"]!=who:
                raise Problem("digest")
            return {"file":info,"receipts":[receipt],"state":self.state(who)}

    def invoice(self, ident):
        row=json.loads(self.render("invoice/"+canonical_id(ident)))
        if not row or row.get("id")!=ident:
            raise Problem("missing")
        return row

    def request(self, who, ugnot, minutes, ident="", revision=0):
        if not who or not isinstance(ugnot,str) or not re.fullmatch(r'[1-9][0-9]{0,12}',ugnot) or int(ugnot)>10**12:
            raise Problem("amount")
        if type(minutes) is not int or not 5<=minutes<=43200:
            raise Problem("duration")
        if type(revision) is not int or not 0<=revision<=2147483647:
            raise Problem("file")
        with self.lock:
            if ident:
                info = self.manifest(ident,revision)
                if not info or revision==0 or info["owner"]!=who:
                    raise Problem("file")
            elif revision or ident!="":
                raise Problem("file")
            n=self.state(None)["requests"]+1
            receipt=self._call(who,"Request",ugnot,minutes,ident,revision)
            row=self.invoice(n)
            if row["recipient"]!=who or row["ugnot"]!=ugnot or row["file"]!=ident or row["revision"]!=revision:
                raise Problem("mismatch")
            return {"invoice":row,"receipts":[receipt]}

    def settle(self, who, ident, reference, recipient, ugnot, *, cancel=False):
        with self.lock:
            p=self.invoice(ident)
            if not who or not isinstance(reference,str) or not REF.fullmatch(reference) or p["reference"]!=reference or \
                p["recipient"]!=recipient or p["ugnot"]!=ugnot or p["status"]!="open":
                raise Problem("conflict")
            if cancel:
                if recipient!=who:
                    raise Problem("owner")
                receipt=self._call(who,"WithdrawRequest",ident)
            else:
                if who==recipient:
                    raise Problem("self")
                if int(ugnot)+300000>int(self.render("balance/"+who)):
                    raise Problem("balance")
                args=["-max-deposit","100000000ugnot","-pkgpath",self.realm,"-func","Pay","-send",ugnot+"ugnot"]
                for v in (ident,recipient,ugnot,reference):
                    args+=["-args",str(v)]
                receipt=dict(self._tx(who,"call",args),action="Pay")
            final=self.invoice(ident)
            if final["reference"]!=reference or final["status"]!=("cancelled" if cancel else "paid"):
                raise Problem("mismatch")
            if not cancel and (final["payer"]!=who or final["height"]!=receipt["height"]):
                raise Problem("mismatch")
            return {"invoice":final,"receipts":[receipt]}

    def proof(self, ident):
        """The development ledger mines a single submitted message per block."""
        p=self.invoice(ident)
        if p["status"]!="paid" or p["height"]<=0:
            raise Problem("request")
        block=(self.ledger.block(self,p["height"]) if self.ledger else
               self._rpc("/block?height="+str(p["height"]))["block"])
        header=block["header"]
        txs=block["data"]["txs"]
        if header["chain_id"]!="dev" or int(header["height"])!=p["height"] or len(txs)!=1:
            raise Problem("mismatch")
        raw=base64.b64decode(txs[0],validate=True)
        digest=hashlib.sha256(raw).digest()
        if p["reference"].encode() not in raw or self.realm.encode() not in raw:
            raise Problem("mismatch")
        return {"invoice":p,"network":"dev","realm":self.realm,"height":p["height"],
                "hash":base64.b64encode(digest).decode(),"hex":digest.hex(),"time":header["time"]}
