// Append-only text on Portleaf's isolated development chain. Topic lists,
// account history and search can all be recovered from these records.
package forum

import (
	"chain/runtime"
	"chain/runtime/unsafe"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"strconv"
	"strings"
	"time"
)

const span = 16

// The installing dev account pays for eight empty page maps. No messages
// or accounts are created. On later page boundaries the estimate flags the
// additional storage and requires a fresh review.
const initialPages = 8

var next = 1
var pages = initial()

func initial() map[int]map[int]string {
	slots := make(map[int]map[int]string)
	for i := 0; i < initialPages; i++ {
		slots[i] = make(map[int]string)
	}
	return slots
}

func entry(id int) string {
	if id < 1 || id >= next {
		return ""
	}
	return pages[(id-1)/span][id]
}

// A fixed width keeps the estimate stable across height boundaries during
// wallet enrolment. Never truncate heights that outgrow seven base-36 digits.
func blockNumber() string {
	n := strconv.FormatInt(runtime.ChainHeight(), 36)
	if len(n) < 7 {
		n = strings.Repeat("0", 7-len(n)) + n
	}
	return n
}

func boardKey(section string) string {
	switch section {
	case "general":
		return "g"
	case "help":
		return "h"
	case "builders":
		return "b"
	case "markets":
		return "m"
	case "governance":
		return "v"
	}
	panic("invalid board")
}

// Parent zero starts a topic. A positive parent is a root here. A negative
// parent references a journal root known when this package was installed.
// Expected binds this transaction to the slot for which storage was quoted.
func Post(cur realm, section string, parent int, title string, body []byte, digest string, expected int) int {
	if runtime.ChainID() != "dev" || !cur.IsCurrent() || !cur.Previous().IsUserCall() || len(unsafe.OriginSend()) != 0 {
		panic("direct dev wallet call without coins required")
	}
	if expected != next-1 {
		panic("refresh estimate")
	}
	code := boardKey(section)
	if len(body) == 0 || len(body) > 4096 {
		panic("invalid post")
	}
	text := string(body)
	if strings.TrimSpace(text) == "" || string([]rune(text)) != text {
		panic("invalid post")
	}
	sum := sha256.Sum256(body)
	if hex.EncodeToString(sum[:]) != digest {
		panic("invalid checksum")
	}
	if parent == 0 {
		if len(title) == 0 || len(title) > 128 || strings.TrimSpace(title) != title || strings.ContainsAny(title, "\r\n") || string([]rune(title)) != title {
			panic("invalid title")
		}
	} else {
		if title != "" {
			panic("invalid title")
		}
		if parent < 0 {
			if legacy[-parent] != section {
				panic("invalid topic")
			}
		} else {
			fields := strings.SplitN(entry(parent), "\n", 7)
			if len(fields) != 7 || fields[3] != code || fields[4] != "0" {
				panic("invalid topic")
			}
		}
	}

	// Only the final field can contain newlines. Transaction arguments
	// already commit to the digest. Replies inherit the title on read.
	id := next
	slot := (id - 1) / span
	if pages[slot] == nil {
		pages[slot] = make(map[int]string)
	}
	next++
	pages[slot][id] = strings.Join([]string{
		cur.Previous().Address().String(),
		blockNumber(),
		strconv.FormatInt(time.Now().Unix(), 10),
		code, strconv.Itoa(parent), title, text,
	}, "\n")
	return id
}

// Render returns base64 on a single line per entry, never executable markup.
func Render(path string) string {
	if path == "head" {
		return "portleaf.forum.v1/" + runtime.ChainID() + "/" + strconv.Itoa(next-1) + "/" + strconv.FormatBool(pages[(next-1)/span] == nil)
	}
	p := strings.SplitN(path, "/", 2)
	if len(p) != 2 {
		return ""
	}
	id, err := strconv.Atoi(p[1])
	if err != nil || id < 1 || id >= next {
		return ""
	}
	if p[0] == "entry" {
		return base64.StdEncoding.EncodeToString([]byte(entry(id)))
	}
	if p[0] == "batch" {
		rows := []string{}
		for i := id; i < next && i < id+8; i++ {
			rows = append(rows, base64.StdEncoding.EncodeToString([]byte(entry(i))))
		}
		return strings.Join(rows, "\n")
	}
	return ""
}
