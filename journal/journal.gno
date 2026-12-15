// An isolated development ledger. USD-test is a practice unit with no
// monetary value, reserves, redemption, market price or mainnet counterpart.
package journal

import (
	"chain/runtime"
	"chain/runtime/unsafe"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

const welcome = 100000000
const maxBytes = 32768
const pageSize = 8

type account struct {
	balance int64
	nonce   int
	count   int
	pages   map[int][]int
	saved   map[string]int
}
type entry struct {
	id                     int
	kind                   string
	owner, recipient       address
	created, block, amount int64
	title, mime, digest    string
	board                  string
	topic                  int
	body                   []byte
}

var users = make(map[address]*account)
var events = make(map[int]*entry)
var last int

func caller(cur realm) address {
	if runtime.ChainID() != "dev" || !cur.IsCurrent() || !cur.Previous().IsUserCall() || len(unsafe.OriginSend()) != 0 {
		panic("direct dev wallet call without coins required")
	}
	return cur.Previous().Address()
}
func Faucet(cur realm) {
	enrol(caller(cur))
}
func enrol(who address) {
	if users[who] != nil {
		panic("already claimed")
	}
	users[who] = &account{balance: welcome, pages: make(map[int][]int), saved: make(map[string]int)}
}
func accountFor(who address, nonce int) *account {
	a := users[who]
	if a == nil || nonce != a.nonce {
		panic("refresh wallet")
	}
	return a
}
func index(a *account, id int) {
	slot := a.count / pageSize
	a.pages[slot] = append(a.pages[slot], id)
	a.count++
}
func record(a *account, e *entry) int {
	last++
	a.nonce++
	e.id = last
	e.created = time.Now().Unix()
	e.block = runtime.ChainHeight()
	events[last] = e
	index(a, last)
	return last
}

// Send moves six-decimal test units only between enrolled accounts.
// The sender's expected nonce prevents an accidental duplicate debit.
func Send(cur realm, to address, micros int64, nonce int) int {
	return send(caller(cur), to, micros, nonce)
}
func send(who, to address, micros int64, nonce int) int {
	a, b := accountFor(who, nonce), users[to]
	if who == to || b == nil || micros <= 0 || micros > a.balance || b.balance > 9223372036854775807-micros {
		panic("invalid transfer")
	}
	a.balance -= micros
	b.balance += micros
	id := record(a, &entry{kind: "send", owner: who, recipient: to, amount: micros})
	index(b, id)
	return id
}

// Save commits the bytes, their type and a human label in a single call.
// A URL is data here. The realm never retrieves the page it references.
func Save(cur realm, kind, title, mime string, body []byte, digest string, nonce int) int {
	return save(caller(cur), kind, title, mime, body, digest, nonce)
}
func save(who address, kind, title, mime string, body []byte, digest string, nonce int) int {
	a := accountFor(who, nonce)
	if len(body) == 0 || len(body) > maxBytes || !utf8.ValidString(title) || len(title) > 128 || strings.TrimSpace(title) == "" {
		panic("invalid content")
	}
	for _, c := range title {
		if !strconv.IsPrint(c) {
			panic("invalid title")
		}
	}
	switch kind {
	case "youtube", "link", "note", "digest", "snapshot":
		if mime != "text/plain" {
			panic("expected text")
		}
	case "copy":
		if mime != "image/webp" && mime != "image/jpeg" {
			panic("expected image")
		}
	case "file":
		switch mime {
		case "image/webp", "image/png", "image/jpeg", "image/gif", "video/mp4", "video/webm", "text/plain", "application/pdf", "application/octet-stream":
		default:
			panic("unsupported file")
		}
	default:
		panic("unsupported kind")
	}
	sum := sha256.Sum256(body)
	if hex.EncodeToString(sum[:]) != digest {
		panic("invalid checksum")
	}
	if a.saved[digest] != 0 {
		panic("duplicate")
	}
	id := record(a, &entry{kind: kind, owner: who, title: title, mime: mime, body: body, digest: digest})
	a.saved[digest] = id
	return id
}

func i64(n int64) string { return strconv.FormatInt(n, 10) }
func entryJSON(e *entry) string {
	if e == nil {
		return "null"
	}
	common := "{\"id\":" + strconv.Itoa(e.id) + ",\"kind\":" + strconv.Quote(e.kind) + ",\"owner\":" + strconv.Quote(e.owner.String()) +
		",\"time\":" + i64(e.created) + ",\"height\":" + i64(e.block)
	if e.kind == "send" {
		return common + ",\"to\":" + strconv.Quote(e.recipient.String()) + ",\"amount\":" + strconv.Quote(i64(e.amount)) + "}"
	}
	if e.kind == "post" {
		common += ",\"board\":" + strconv.Quote(e.board) + ",\"topic\":" + strconv.Itoa(e.topic)
	}
	return common + ",\"title\":" + strconv.Quote(e.title) + ",\"mime\":" + strconv.Quote(e.mime) +
		",\"digest\":" + strconv.Quote(e.digest) + ",\"size\":" + strconv.Itoa(len(e.body)) + "}"
}

func catalog(a *account, page int) string {
	if page < 0 || page > 100000000 {
		return "null"
	}
	rows := []string{}
	end := 0
	if a != nil {
		end = a.count - page*pageSize
	}
	for n := end - 1; n >= 0 && n >= end-pageSize; n-- {
		rows = append(rows, entryJSON(events[a.pages[n/pageSize][n%pageSize]]))
	}
	return "{\"rows\":[" + strings.Join(rows, ",") + "],\"more\":" + strconv.FormatBool(end > pageSize) + "}"
}

// Render is read-only. Each lookup and each page has bounded work.
func Render(path string) string {
	p := strings.SplitN(path, "/", 4)
	if p[0] == "boards" || p[0] == "topics" || p[0] == "thread" {
		return forumRead(p)
	}
	if len(p) == 2 {
		switch p[0] {
		case "state":
			base := "{\"chain\":" + strconv.Quote(runtime.ChainID()) + ",\"height\":" + i64(runtime.ChainHeight()) + ",\"last\":" + strconv.Itoa(last)
			a := users[address(p[1])]
			if a == nil {
				return base + ",\"active\":false}"
			}
			return base + ",\"active\":true,\"nonce\":" + strconv.Itoa(a.nonce) + ",\"count\":" + strconv.Itoa(a.count) + ",\"balance\":" + strconv.Quote(i64(a.balance)) + "}"
		case "entry", "body":
			n, err := strconv.Atoi(p[1])
			if err == nil && events[n] != nil {
				if p[0] == "entry" {
					return entryJSON(events[n])
				}
				return base64.StdEncoding.EncodeToString(events[n].body)
			}
		}
	}
	if len(p) == 3 && len(p[1]) == 40 {
		a := users[address(p[1])]
		if p[0] == "history" {
			page, err := strconv.Atoi(p[2])
			if err == nil {
				return catalog(a, page)
			}
		}
		if p[0] == "find" && len(p[2]) == 64 && a != nil {
			return strconv.Itoa(a.saved[p[2]])
		}
	}
	if path == "" {
		return "# Portleaf\n\nAppend-only records and USD-test on an independent Gno development chain. No monetary value."
	}
	return "null"
}
