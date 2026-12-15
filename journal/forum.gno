package journal

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"strconv"
	"strings"
	"unicode/utf8"
)

// Posts are entries that can only be appended. These mutable links order
// topics by recent activity, without changing any earlier post.
type topic struct {
	id, newer, older, count, latest int
	pages                           map[int][]int
}
type board struct{ head, topics, posts int }

var boards = make(map[string]*board)
var topics = make(map[int]*topic)

func knownBoard(k string) bool {
	switch k {
	case "general", "help", "builders", "markets", "governance":
		return true
	}
	return false
}
func bump(b *board, t *topic) {
	if b.head == t.id {
		return
	}
	if t.newer != 0 {
		topics[t.newer].older = t.older
	}
	if t.older != 0 {
		topics[t.older].newer = t.newer
	}
	if b.head != 0 {
		topics[b.head].newer = t.id
	}
	t.newer = 0
	t.older = b.head
	b.head = t.id
}

// Post starts a topic when parent is 0. A reply names the first post
// and uses its board and title. There is no edit or delete operation.
func Post(cur realm, section string, parent int, title string, body []byte, digest string, nonce int) int {
	return post(caller(cur), section, parent, title, body, digest, nonce)
}
func post(who address, section string, parent int, title string, body []byte, digest string, nonce int) int {
	a := accountFor(who, nonce)
	if !knownBoard(section) || len(body) == 0 || len(body) > 4096 {
		panic("invalid post")
	}
	// The writer validates UTF-8 before signing. Keep bodies opaque here:
	// hash the raw bytes once, and return base64, never rendered content.
	sum := sha256.Sum256(body)
	if hex.EncodeToString(sum[:]) != digest {
		panic("invalid checksum")
	}
	t := topics[parent]
	b := boards[section]
	if parent == 0 {
		if len(title) > 128 || !utf8.ValidString(title) || strings.TrimSpace(title) == "" {
			panic("invalid title")
		}
		for _, c := range title {
			if !strconv.IsPrint(c) {
				panic("invalid title")
			}
		}
		if b == nil {
			b = &board{}
			boards[section] = b
		}
		t = &topic{id: last + 1, pages: make(map[int][]int)}
		topics[t.id] = t
		b.topics++
	} else {
		if b == nil || t == nil || title != "" || events[parent].board != section {
			panic("invalid topic")
		}
		title = events[parent].title
	}
	id := record(a, &entry{kind: "post", title: title, body: body, digest: digest, mime: "text/plain", owner: who, topic: t.id, board: section})
	bump(b, t)
	slot := t.count / pageSize
	t.pages[slot] = append(t.pages[slot], id)
	t.latest = id
	t.count++
	b.posts++
	return id
}
func topicRow(t *topic) string {
	return "{\"first\":" + entryJSON(events[t.id]) + ",\"latest\":" + entryJSON(events[t.latest]) + ",\"count\":" + strconv.Itoa(t.count) + "}"
}
func boardRow(section string) string {
	b := boards[section]
	if b == nil {
		b = &board{}
	}
	latest := "null"
	if b.head > 0 {
		latest = entryJSON(events[topics[b.head].latest])
	}
	return "{\"board\":" + strconv.Quote(section) + ",\"posts\":" + strconv.Itoa(b.posts) + ",\"topics\":" + strconv.Itoa(b.topics) + ",\"latest\":" + latest + "}"
}
func forumRead(p []string) string {
	rows := []string{}
	if len(p) == 1 && p[0] == "boards" {
		for _, section := range []string{"general", "help", "builders", "markets", "governance"} {
			rows = append(rows, boardRow(section))
		}
		return "{\"boards\":[" + strings.Join(rows, ",") + "]}"
	}
	if len(p) != 3 {
		return "null"
	}
	n, err := strconv.Atoi(p[2])
	if err != nil || n < 0 || n > 999999999999 {
		return "null"
	}
	if p[0] == "topics" && knownBoard(p[1]) {
		b := boards[p[1]]
		if b == nil {
			b = &board{}
		}
		if n == 0 {
			n = b.head
		}
		for n != 0 && len(rows) < pageSize {
			t := topics[n]
			if t == nil || events[n].board != p[1] {
				return "null"
			}
			rows = append(rows, topicRow(t))
			n = t.older
		}
		return "{\"topics\":[" + strings.Join(rows, ",") + "],\"next\":" + strconv.Itoa(n) + ",\"total\":" + strconv.Itoa(b.topics) + "}"
	}
	if p[0] == "thread" {
		id, err := strconv.Atoi(p[1])
		if err != nil || topics[id] == nil {
			return "null"
		}
		t := topics[id]
		if n*pageSize >= t.count {
			return "null"
		}
		for _, eid := range t.pages[n] {
			e := events[eid]
			rows = append(rows, "{\"entry\":"+entryJSON(e)+",\"content\":"+"\""+base64.StdEncoding.EncodeToString(e.body)+"\""+"}")
		}
		return "{\"rows\":[" + strings.Join(rows, ",") + "],\"page\":" + strconv.Itoa(n) + ",\"count\":" + strconv.Itoa(t.count) + ",\"more\":" + strconv.FormatBool((n+1)*pageSize < t.count) + "}"
	}
	return "null"
}
