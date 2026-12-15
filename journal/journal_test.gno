package journal

import (
	"strconv"
	"strings"
	"testing"
	"time"
)

const alice = address("g1rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrnyd42h")
const bob = address("g199999999999999999999999999999999umx8jt")
const hello = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"

func clearState() {
	users = make(map[address]*account)
	events = make(map[int]*entry)
	last = 0
}
func asUser(who address, network string) {
	testing.SetContext(testing.Context{OriginCaller: who, CurrentRealm: testing.NewUserRealm(who), ChainID: network, Height: 32, Time: time.Unix(1797281000, 0)})
}
func reject(cur realm, t *testing.T, want string, call func(realm)) {
	defer func() {
		if a := recover(); a != want {
			t.Fatalf("expected %q, got %v", want, a)
		}
	}()
	call(cur)
}
func TestDevelopmentOnly(cur realm, t *testing.T) {
	defer clearState()
	asUser(alice, "gnoland-1")
	reject(cross(cur), t, "direct dev wallet call without coins required", func(cur realm) { Faucet(cur) })
	asUser(alice, "dev")
	Faucet(cross(cur))
	reject(cross(cur), t, "already claimed", func(cur realm) { Faucet(cur) })
	reject(cross(cur), t, "invalid transfer", func(cur realm) { Send(cur, bob, 1, 0) })
	if users[alice].balance != welcome || last != 0 {
		t.Fatal("unexpected debit")
	}
}
func TestSend(cur realm, t *testing.T) {
	defer clearState()
	asUser(bob, "dev")
	Faucet(cross(cur))
	asUser(alice, "dev")
	Faucet(cross(cur))
	reject(cross(cur), t, "invalid transfer", func(cur realm) { Send(cur, alice, 1, 0) })
	for _, v := range []int64{-1, 0, welcome + 1, 9223372036854775807} {
		reject(cross(cur), t, "invalid transfer", func(cur realm) { Send(cur, bob, v, 0) })
	}
	n := Send(cross(cur), bob, 1000001, 0)
	if n != 1 || users[alice].balance != 98999999 || users[bob].balance != 101000001 || users[bob].nonce != 0 || users[alice].nonce != 1 {
		t.Fatal("accounting")
	}
	reject(cross(cur), t, "refresh wallet", func(cur realm) { Send(cur, bob, 1000001, 0) })
	if last != 1 || !strings.Contains(Render("entry/1"), "1000001") || catalog(users[bob], 0) != catalog(users[alice], 0) {
		t.Fatal("receipt")
	}
}
func TestRecord(cur realm, t *testing.T) {
	defer clearState()
	asUser(alice, "dev")
	Faucet(cross(cur))
	reject(cross(cur), t, "invalid checksum", func(cur realm) { Save(cur, "note", "Hi", "text/plain", []byte("hi"), hello, 0) })
	reject(cross(cur), t, "invalid title", func(cur realm) { Save(cur, "note", "A\nB", "text/plain", []byte("hello"), hello, 0) })
	reject(cross(cur), t, "invalid content", func(cur realm) { Save(cur, "note", "Hi", "text/plain", make([]byte, maxBytes+1), hello, 0) })
	reject(cross(cur), t, "unsupported kind", func(cur realm) { Save(cur, "send", "Hi", "text/plain", []byte("hello"), hello, 0) })
	n := Save(cross(cur), "note", "기억", "text/plain", []byte("hello"), hello, 0)
	reject(cross(cur), t, "duplicate", func(cur realm) { Save(cur, "note", "Hi", "text/plain", []byte("hello"), hello, 1) })
	if n != 1 || Render("body/1") != "aGVsbG8=" || Render("find/"+alice.String()+"/"+hello) != "1" || !strings.Contains(Render("entry/1"), hello) {
		t.Fatal("bytes and digest")
	}
	if Render("entry/2") != "null" || Render("history/"+alice.String()+"/-1") != "null" {
		t.Fatal("unknown read")
	}
}
func TestPages(cur realm, t *testing.T) {
	defer clearState()
	asUser(bob, "dev")
	Faucet(cross(cur))
	asUser(alice, "dev")
	Faucet(cross(cur))
	for n := 0; n < pageSize+1; n++ {
		Send(cross(cur), bob, 1, n)
	}
	page := catalog(users[alice], 0)
	if !strings.Contains(page, "\"more\":true") || !strings.HasPrefix(page, "{\"rows\":[{\"id\":"+strconv.Itoa(pageSize+1)) || !strings.Contains(catalog(users[bob], 1), "\"id\":1,") {
		t.Fatal("pagination")
	}
}
