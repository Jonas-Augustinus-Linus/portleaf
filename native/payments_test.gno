package portleaf

import (
	"chain"
	"chain/banker"
	"strconv"
	"strings"
	"testing"
	"time"
)

func cleanupBills() {
	serial = 0
	invoices = make(map[int]*invoice)
	incoming = make(map[address]*history)
	outgoing = make(map[address]*history)
	resetStorage()
	storageAs(storeAlice)
}
func switchTo(c testing.Context) { testing.SetContext(c) }
func payFrom(who address, amount int64) {
	c := testing.Context{OriginCaller: who, CurrentRealm: testing.NewUserRealm(who), ChainID: "dev", Height: 78, Time: time.Unix(1777777800, 0)}
	if amount > 0 {
		c.OriginSend = chain.Coins{chain.NewCoin("ugnot", amount)}
	}
	testing.SetContext(c)
}
func TestPinnedReceipt(cur realm, t *testing.T) {
	defer cleanupBills()
	storageAs(storeAlice)
	doc := Note(cross(cur), "work.txt", "hello")
	id := Request(cross(cur), 1250030, 60, doc, 1)
	p := invoices[id]
	if p.digest != hashHello || p.state() != "open" || !strings.Contains(Render("request/1"), p.fingerprint) {
		t.Fatal("invalid invoice")
	}
	Save(cross(cur), doc, 1, "revision.txt", "text/plain", []byte("updated"))
	if p.digest != hashHello || p.version != 1 || !strings.Contains(Render("request/1"), doc+"/1") {
		t.Fatal("request followed revision")
	}
	b := banker.NewReadonlyBanker()
	a := b.GetCoin(storeAlice, "ugnot")
	payFrom(storeBob, 1250030)
	testing.IssueCoins(realmAddressForTest(cross(cur)), chain.Coins{chain.NewCoin("ugnot", 1250030)})
	Pay(cross(cur), id, storeAlice, p.amount, p.fingerprint)
	if p.state() != "paid" || p.payer != storeBob || p.block != 78 || p.paid != 1777777800 || b.GetCoin(storeAlice, "ugnot") != a+1250030 {
		t.Fatal("payment not settled")
	}
	if !strings.Contains(Render("ko/request/1"), "결제 영수증") || strings.Contains(Render("request/1"), "func=Pay") {
		t.Fatal("stale payment form")
	}
	if Payments(storeBob, true, 0) != Payments(storeAlice, false, 0) || !strings.Contains(Payments(storeBob, true, 0), hashHello) {
		t.Fatal("missing receipt")
	}
	storageRejectCall(cross(cur), t, "request closed", func(cur realm) { Pay(cur, id, storeAlice, p.amount, p.fingerprint) })
	if b.GetCoin(storeAlice, "ugnot") != a+1250030 {
		t.Fatal("replayed")
	}
}
func TestFailClosed(cur realm, t *testing.T) {
	defer cleanupBills()
	storageAs(storeAlice)
	id := Request(cross(cur), 12, 5, "", 0)
	p := invoices[id]
	payFrom(storeAlice, 12)
	storageRejectCall(cross(cur), t, "cannot pay yourself", func(cur realm) { Pay(cur, id, storeAlice, 12, p.fingerprint) })
	storageAs(storeBob)
	storageRejectCall(cross(cur), t, "not request owner", func(cur realm) { WithdrawRequest(cur, id) })
	for _, n := range []int64{0, 11, 13} {
		payFrom(storeBob, n)
		storageRejectCall(cross(cur), t, "attach exact amount", func(cur realm) { Pay(cur, id, storeAlice, 12, p.fingerprint) })
	}
	payFrom(storeBob, 12)
	storageRejectCall(cross(cur), t, "request changed", func(cur realm) { Pay(cur, id, storeBob, 12, p.fingerprint) })
	storageRejectCall(cross(cur), t, "request changed", func(cur realm) { Pay(cur, id, storeAlice, 13, p.fingerprint) })
	storageRejectCall(cross(cur), t, "request changed", func(cur realm) { Pay(cur, id, storeAlice, 12, hashHello) })
	storageRejectCall(cross(cur), t, "do not attach funds", func(cur realm) { Request(cur, 12, 5, "", 0) })
	testing.SetOriginSend(chain.Coins{chain.NewCoin("ugnot", 12), chain.NewCoin("utest", 1)})
	storageRejectCall(cross(cur), t, "attach exact amount", func(cur realm) { Pay(cur, id, storeAlice, 12, p.fingerprint) })
	if p.state() != "open" || p.payer != "" || outgoing[storeBob] != nil {
		t.Fatal("partial settlement")
	}
	storageAs(storeAlice)
	WithdrawRequest(cross(cur), id)
	if p.state() != "cancelled" {
		t.Fatal("still open")
	}
	payFrom(storeBob, 12)
	storageRejectCall(cross(cur), t, "request closed", func(cur realm) { Pay(cur, id, storeAlice, 12, p.fingerprint) })
}
func TestExpiryAndDomain(cur realm, t *testing.T) {
	defer cleanupBills()
	storageAs(storeAlice)
	id := Request(cross(cur), 1, 5, "", 0)
	p := invoices[id]
	if p.fingerprint == reference(p, "gno.land/r/demo/other") {
		t.Fatal("missing package binding")
	}
	c := testing.Context{OriginCaller: storeBob, CurrentRealm: testing.NewUserRealm(storeBob), OriginSend: chain.Coins{chain.NewCoin("ugnot", 1)}, ChainID: "different", Height: 79, Time: time.Unix(p.expires-1, 0)}
	switchTo(c)
	storageRejectCall(cross(cur), t, "request changed", func(cur realm) { Pay(cur, id, storeAlice, 1, p.fingerprint) })
	c.ChainID = "dev"
	c.Time = time.Unix(p.expires, 0)
	switchTo(c)
	if p.state() != "expired" {
		t.Fatal("expiry boundary")
	}
	storageRejectCall(cross(cur), t, "request closed", func(cur realm) { Pay(cur, id, storeAlice, 1, p.fingerprint) })
}
func TestOnlyOwnedDocuments(cur realm, t *testing.T) {
	defer cleanupBills()
	storageAs(storeAlice)
	id := Note(cross(cur), "x", "hello")
	storageRejectCall(cross(cur), t, "pin a file revision", func(cur realm) { Request(cur, 1, 60, id, 0) })
	storageRejectCall(cross(cur), t, "document must be yours", func(cur realm) { Request(cur, 1, 60, id, 2) })
	storageRejectCall(cross(cur), t, "unexpected revision", func(cur realm) { Request(cur, 1, 60, "", 1) })
	storageRejectCall(cross(cur), t, "invalid duration", func(cur realm) { Request(cur, 1, 4, "", 0) })
	storageRejectCall(cross(cur), t, "invalid duration", func(cur realm) { Request(cur, 1, 43201, "", 0) })
	storageRejectCall(cross(cur), t, "invalid amount", func(cur realm) { Request(cur, 0, 30, "", 0) })
	storageRejectCall(cross(cur), t, "invalid amount", func(cur realm) { Request(cur, 1000000000001, 30, "", 0) })
	storageAs(storeBob)
	storageRejectCall(cross(cur), t, "document must be yours", func(cur realm) { Request(cur, 1, 60, id, 1) })
	storageRejectCall(cross(cur), t, "not file owner", func(cur realm) { Save(cur, id, 1, "x", "text/plain", []byte("oops")) })
	storageRejectCall(cross(cur), t, "use 1 to 12288 bytes", func(cur realm) { Note(cur, "y", strings.Repeat("y", 12289)) })
	storageRejectCall(cross(cur), t, "invalid text", func(cur realm) { Note(cur, "y", "\x00") })
	if serial != 0 || len(invoices) != 0 || incoming[storeBob] != nil {
		t.Fatal("invalid data persisted")
	}
}
func TestNativePages(cur realm, t *testing.T) {
	defer cleanupBills()
	storageAs(storeAlice)
	for i := 1; i <= 23; i++ {
		Request(cross(cur), int64(i), 1440, "", 0)
	}
	first := Payments(storeAlice, false, 0)
	if !strings.Contains(first, `"more":true`) || strings.Count(first, `"id":`) != 10 || strings.Contains(first, `"id":13,`) {
		t.Fatal("first page")
	}
	if !strings.Contains(Payments(storeAlice, false, 1), `"id":13,`) || strings.Count(Payments(storeAlice, false, 2), `"id":`) != 3 {
		t.Fatal("other pages")
	}
	for _, n := range []int{-1, 3, 9223372036854775807} {
		if Payments(storeAlice, false, n) != `{"items":[],"more":false}` {
			t.Fatal("bounds")
		}
	}
	for _, lang := range codes {
		for _, path := range []string{"", "request/1", "wallet/" + storeAlice.String() + "/1"} {
			out := Render(lang + "/" + path)
			if !strings.Contains(out, "# Portleaf") || strings.Contains(out, "<script>") {
				t.Fatal("missing page " + lang + path)
			}
		}
	}
	for _, s := range []string{"x", "01", "-1", "+1", strconv.Itoa(99)} {
		if Render("invoice/"+s) != "null" {
			t.Fatal("invalid input")
		}
	}
	if coins(0) != "0 GNOT" || coins(7000000) != "7 GNOT" || coins(120000000) != "120 GNOT" || coins(1) != "0.000001 GNOT" {
		t.Fatal("money format")
	}
}
func TestLiteralText(cur realm, t *testing.T) {
	defer cleanupBills()
	storageAs(storeAlice)
	id := Note(cross(cur), "a`[link](example)", "x\n\n```\r\n# heading\n![img](unwanted)\r<script>")
	body := Render("file/" + id + "/1")
	if !strings.Contains(body, "    # heading") || strings.Contains(body, "\n![img]") || strings.Contains(body, "\n<script>") {
		t.Fatal("preview not literal")
	}
	if strings.Contains(Render("info"), "[link]") || strings.Contains(Render("request/1)\n![img](unwanted)"), "unwanted") {
		t.Fatal("untrusted markdown")
	}
}

// Cross into the package under test so the simulated transfer uses the actual module path.
func realmAddressForTest(cur realm) address { return cur.Address() }
