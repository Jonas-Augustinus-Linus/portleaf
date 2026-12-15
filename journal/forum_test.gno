package journal

import (
	"strings"
	"testing"
)

func resetForum() {
	clearState()
	topics = make(map[int]*topic)
	boards = make(map[string]*board)
}

func TestForum(cur realm, t *testing.T) {
	defer resetForum()
	asUser(alice, "dev")
	Faucet(cross(cur))
	reject(cross(cur), t, "invalid post", func(cur realm) { Post(cur, "unknown", 0, "Hello", []byte("hello"), hello, 0) })
	id := Post(cross(cur), "help", 0, "Hi", []byte("hello"), hello, 0)
	before := Render("entry/1")
	Post(cross(cur), "help", 0, "Second", []byte("hello"), hello, 1)
	if boards["help"].head != 2 {
		t.Fatal("head")
	}
	asUser(bob, "dev")
	Faucet(cross(cur))
	reject(cross(cur), t, "invalid topic", func(cur realm) { Post(cur, "markets", id, "", []byte("hello"), hello, 0) })
	reject(cross(cur), t, "invalid topic", func(cur realm) { Post(cur, "help", id, "New title", []byte("hello"), hello, 0) })
	for i := 0; i < 9; i++ {
		Post(cross(cur), "help", id, "", []byte("hello"), hello, i)
	}
	if before != Render("entry/1") || boards["help"].head != id || topics[id].older != 2 || topics[2].newer != id || topics[2].older != 0 {
		t.Fatal("changed post or lost a topic")
	}
	if !strings.Contains(Render("boards"), "\"posts\":11") || !strings.Contains(Render("topics/help/0"), "Second") || !strings.Contains(Render("thread/1/0"), "\"more\":true") || !strings.Contains(Render("thread/1/1"), "aGVsbG8=") {
		t.Fatal("read")
	}
	if Render("thread/3/0") != "null" || Render("topics/general/1") != "null" {
		t.Fatal("incorrect forum")
	}
}
