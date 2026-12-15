package forum

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"strings"
	"testing"
	"time"
)

const alice = address("g1rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrnyd42h")
const bob = address("g199999999999999999999999999999999umx8jt")
const hello = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"

func reset() {
	pages = initial()
	legacy = map[int]string{}
	next = 1
}

func login(who address, network string) {
	testing.SetContext(testing.Context{OriginCaller: who, CurrentRealm: testing.NewUserRealm(who), ChainID: network, Height: 36, Time: time.Unix(1797281000, 0)})
}

func deny(cur realm, t *testing.T, reason string, f func(realm)) {
	defer func() {
		if a := recover(); a != reason {
			t.Fatalf("expected %q, got %v", reason, a)
		}
	}()
	f(cur)
}

func TestOnlyDev(cur realm, t *testing.T) {
	defer reset()
	login(alice, "gnoland-1")
	deny(cross(cur), t, "direct dev wallet call without coins required", func(cur realm) { Post(cur, "help", 0, "Title", []byte("hello"), hello, 0) })
	if next != 1 {
		t.Fatal("wrote on another network")
	}
}

func TestImmutable(cur realm, t *testing.T) {
	defer reset()
	login(alice, "dev")
	body := "One\n한글\n>>1\n<script>"
	sum := sha256.Sum256([]byte(body))
	id := Post(cross(cur), "help", 0, "Title", []byte(body), hex.EncodeToString(sum[:]), 0)
	raw := Render("entry/1")
	if id != 1 || raw != base64.StdEncoding.EncodeToString([]byte(alice.String()+"\n0000010\n1797281000\nh\n0\nTitle\n"+body)) {
		t.Fatal("record or provenance")
	}
	login(bob, "dev")
	answer := func(cur realm) { Post(cur, "help", id, "", []byte("hello"), hello, 1) }
	answer(cross(cur))
	deny(cross(cur), t, "refresh estimate", answer)
	deny(cross(cur), t, "invalid title", func(cur realm) { Post(cur, "help", 1, "Hi", []byte("hello"), hello, 2) })
	deny(cross(cur), t, "invalid topic", func(cur realm) { Post(cur, "markets", 1, "", []byte("hello"), hello, 2) })
	deny(cross(cur), t, "invalid topic", func(cur realm) { Post(cur, "help", 2, "", []byte("hello"), hello, 2) })
	for i := 2; i < 17; i++ {
		Post(cross(cur), "help", id, "", []byte("hello"), hello, i)
	}
	if Render("entry/1") != raw || len(pages) != initialPages || len(pages[0]) != 16 || len(pages[1]) != 1 ||
		!strings.HasPrefix(entry(17), bob.String()) || !strings.HasSuffix(entry(17), "\nh\n1\n\nhello") ||
		len(strings.Split(Render("batch/1"), "\n")) != 8 || Render("batch/17") != Render("entry/17") ||
		Render("head") != "portleaf.forum.v1/dev/17/false" || Render("entry/18") != "" || Render("entry/0") != "" {
		t.Fatal("bounded pages and replies")
	}
}

func TestLegacyRoot(cur realm, t *testing.T) {
	defer reset()
	login(bob, "dev")
	legacy[5] = "general"
	deny(cross(cur), t, "invalid topic", func(cur realm) { Post(cur, "general", -6, "", []byte("hello"), hello, 0) })
	deny(cross(cur), t, "invalid topic", func(cur realm) { Post(cur, "help", -5, "", []byte("hello"), hello, 0) })
	Post(cross(cur), "general", -5, "", []byte("hello"), hello, 0)
	if !strings.HasSuffix(entry(1), "\ng\n-5\n\nhello") {
		t.Fatal("legacy pointer")
	}
}

func TestInputs(cur realm, t *testing.T) {
	defer reset()
	login(alice, "dev")
	deny(cross(cur), t, "invalid board", func(cur realm) { Post(cur, "other", 0, "Title", []byte("hello"), hello, 0) })
	deny(cross(cur), t, "invalid checksum", func(cur realm) { Post(cur, "help", 0, "Title", []byte("bye"), hello, 0) })
	for _, title := range []string{"", " ", " hi", "title\nbody", "\r", strings.Repeat("가", 43)} {
		deny(cross(cur), t, "invalid title", func(cur realm) { Post(cur, "help", 0, title, []byte("hello"), hello, 0) })
	}
	for _, body := range []string{"", " \n", string([]byte{255}), strings.Repeat("a", 4097)} {
		deny(cross(cur), t, "invalid post", func(cur realm) { Post(cur, "help", 0, "Title", []byte(body), hello, 0) })
	}
	if next != 1 || len(pages) != initialPages {
		t.Fatal("rejected post changed state")
	}
}

func TestPageBoundary(cur realm, t *testing.T) {
	defer reset()
	login(bob, "dev")
	if Render("head") != "portleaf.forum.v1/dev/0/false" || entry(1) != "" {
		t.Fatal("empty prepaid pages")
	}
	next = initialPages*span + 1
	if Render("head") != "portleaf.forum.v1/dev/128/true" {
		t.Fatal("missing funding notice")
	}
	id := Post(cross(cur), "help", 0, "Title", []byte("hello"), hello, 128)
	if id != 129 || entry(129) == "" || Render("head") != "portleaf.forum.v1/dev/129/false" {
		t.Fatal("first post in a new page")
	}
}
