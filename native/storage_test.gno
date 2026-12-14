package portleaf

import (
	"chain"
	"strconv"
	"strings"
	"testing"
	"time"
)

const storeAlice = address("g1rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrnyd42h")
const storeBob = address("g199999999999999999999999999999999umx8jt")
const fileTestID = "1234567890abcdef1234567890abcdef"
const hashHello = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"
const hashRaw = "758a1d1d540fc17c30b4e3737efd7cdb83cfe8ebb0d3f67dc82e72422f4ce1ac"

// Test cases run in the same realm, so leave no drafts or published entries behind.
func resetStorage() {
	fileRecords = make(map[string]*fileRecord)
	recentFiles = nil
	ownerCatalogs = make(map[address]*ownerCatalog)
}

func storageAs(a address) {
	testing.SetContext(testing.Context{OriginCaller: a, CurrentRealm: testing.NewUserRealm(a), ChainID: "dev", Height: 50, Time: time.Unix(1777777777, 0)})
}

func storageReject(t *testing.T, want string, f func()) {
	defer func() {
		if got := recover(); got != want {
			t.Fatalf("expected %q, got %v", want, got)
		}
	}()
	f()
}

func TestStorageVersions(cur realm, t *testing.T) {
	defer resetStorage()
	mediaID := fileTestID
	storageAs(storeAlice)
	Begin(cross(cur), mediaID, 0, "내 파일 \"1\".txt", "text/plain", 5, hashHello)
	Append(cross(cur), mediaID, 1, 0, []byte("he"), hashHello)
	if Manifest(mediaID, 0) != "null" || Chunk(mediaID, 1, 0) != "" || Files() != "[]" {
		t.Fatal("published incomplete draft")
	}
	if !strings.Contains(Draft(mediaID), `"received":2`) || !strings.Contains(Draft(mediaID), `"chunks":1`) {
		t.Fatal("missing progress")
	}
	Append(cross(cur), mediaID, 1, 1, []byte("llo"), hashHello)
	Publish(cross(cur), mediaID, 1, hashHello)
	v1 := Manifest(mediaID, 0)
	if !strings.Contains(v1, `"name":"내 파일 \"1\".txt"`) || !strings.Contains(v1, `"digest":"`+hashHello+`"`) ||
		!strings.Contains(v1, `"owner":"`+storeAlice.String()+`"`) || !strings.Contains(v1, `"created":1777777777`) ||
		!strings.Contains(v1, `"revision":1`) || !strings.Contains(v1, `"chunks":2`) || Draft(mediaID) != "null" {
		t.Fatal(v1)
	}
	if Chunk(mediaID, 0, 0) != "aGU=" || Chunk(mediaID, 1, 1) != "bGxv" {
		t.Fatal("bad chunk sequence")
	}
	Begin(cross(cur), mediaID, 1, "new.webm", "video/webm", 4, hashRaw)
	Append(cross(cur), mediaID, 2, 0, []byte{255, 0, 1, 128}, hashRaw)
	if Manifest(mediaID, 0) != v1 || Manifest(mediaID, 2) != "null" {
		t.Fatal("exposed unconfirmed edit")
	}
	Publish(cross(cur), mediaID, 2, hashRaw)
	if Manifest(mediaID, 1) != v1 || Chunk(mediaID, 1, 1) != "bGxv" || Chunk(mediaID, 2, 0) != "/wABgA==" ||
		Chunk(mediaID, 0, 0) != "/wABgA==" || Manifest(mediaID, 0) != Manifest(mediaID, 2) ||
		Files() != "["+Manifest(mediaID, 2)+"]" {
		t.Fatal("lost history or duplicated list entry")
	}
	if Chunk(mediaID, 2, -1) != "" || Chunk(mediaID, 1, 2) != "" || Manifest(mediaID, -1) != "null" {
		t.Fatal("unbounded reads")
	}
}

func TestStorageAuthorityAndRaces(cur realm, t *testing.T) {
	defer resetStorage()
	mediaID := fileTestID
	storageAs(storeAlice)
	Begin(cross(cur), mediaID, 0, "a.png", "image/png", 5, hashHello)
	storageReject(t, "upload already in progress", func() { beginFile(storeAlice, mediaID, 0, "b.png", "image/png", 4, hashRaw) })
	storageReject(t, "not file owner", func() { appendFile(storeBob, mediaID, 1, 0, []byte("hello"), hashHello) })
	storageReject(t, "not file owner", func() { cancelFile(storeBob, mediaID, 1, hashHello) })
	storageReject(t, "not file owner", func() { publishFile(storeBob, mediaID, 1, hashHello) })
	storageReject(t, "stale upload", func() { appendFile(storeAlice, mediaID, 2, 0, []byte("hello"), hashHello) })
	storageReject(t, "unexpected chunk", func() { appendFile(storeAlice, mediaID, 1, 1, []byte("hello"), hashHello) })
	Append(cross(cur), mediaID, 1, 0, []byte("hello"), hashHello)
	storageReject(t, "unexpected chunk", func() { appendFile(storeAlice, mediaID, 1, 0, []byte("hello"), hashHello) })
	Publish(cross(cur), mediaID, 1, hashHello)
	storageReject(t, "not file owner", func() { beginFile(storeBob, mediaID, 1, "b.png", "image/png", 4, hashRaw) })
	storageReject(t, "stale file revision", func() { beginFile(storeAlice, mediaID, 0, "b.png", "image/png", 4, hashRaw) })
	Begin(cross(cur), mediaID, 1, "b.png", "image/png", 4, hashRaw)
	Cancel(cross(cur), mediaID, 2, hashRaw)
	Begin(cross(cur), mediaID, 1, "c.txt", "text/plain", 5, hashHello)
	storageReject(t, "stale upload", func() { cancelFile(storeAlice, mediaID, 2, hashRaw) })
	storageReject(t, "stale upload", func() { appendFile(storeAlice, mediaID, 2, 0, []byte{255, 0, 1, 128}, hashRaw) })
	if !strings.Contains(Draft(mediaID), hashHello) || Chunk(mediaID, 0, 0) != "aGVsbG8=" {
		t.Fatal("stale call modified file")
	}
}

func TestStorageLimitsAndDigest(cur realm, t *testing.T) {
	defer resetStorage()
	mediaID := fileTestID
	storageAs(storeAlice)
	for _, name := range []string{"", "..", "../file", "some\nfile", "a\x00b", strings.Repeat("a", 129)} {
		storageReject(t, "invalid file name", func() { beginFile(storeAlice, mediaID, 0, name, "text/plain", 5, hashHello) })
	}
	storageReject(t, "invalid file ID", func() { beginFile(storeAlice, "bad", 0, "a", "text/plain", 5, hashHello) })
	storageReject(t, "invalid digest", func() { beginFile(storeAlice, mediaID, 0, "a", "text/plain", 5, "ABC") })
	storageReject(t, "unsupported media type", func() { beginFile(storeAlice, mediaID, 0, "a", "text/html", 5, hashHello) })
	for _, n := range []int{0, -1, 262145} {
		storageReject(t, "invalid file size", func() { beginFile(storeAlice, mediaID, 0, "a", "text/plain", n, hashHello) })
	}
	Begin(cross(cur), mediaID, 0, "a.txt", "text/plain", 5, hashHello)
	storageReject(t, "invalid chunk size", func() { appendFile(storeAlice, mediaID, 1, 0, nil, hashHello) })
	storageReject(t, "invalid chunk size", func() { appendFile(storeAlice, mediaID, 1, 0, []byte("hello!"), hashHello) })
	storageReject(t, "incomplete upload", func() { publishFile(storeAlice, mediaID, 1, hashHello) })
	Append(cross(cur), mediaID, 1, 0, []byte("world"), hashHello)
	storageReject(t, "digest mismatch", func() { publishFile(storeAlice, mediaID, 1, hashHello) })
	if strings.Contains(Files(), mediaID) || Manifest(mediaID, 1) != "null" {
		t.Fatal("published wrong bytes")
	}
	Cancel(cross(cur), mediaID, 1, hashHello)
	if Draft(mediaID) != "null" {
		t.Fatal("cancelled draft visible")
	}
}

func TestStorageFullFile(cur realm, t *testing.T) {
	defer resetStorage()
	mediaID := fileTestID
	storageAs(storeAlice)
	digest := "8a39d2abd3999ab73c34db2476849cddf303ce389b35826850f9a700589b4a90"
	Begin(cross(cur), mediaID, 0, "clip.mp4", "video/mp4", 262144, digest)
	storageReject(t, "invalid chunk size", func() { appendFile(storeAlice, mediaID, 1, 0, make([]byte, 12289), digest) })
	for i := 0; i < 21; i++ {
		Append(cross(cur), mediaID, 1, i, make([]byte, 12288), digest)
	}
	Append(cross(cur), mediaID, 1, 21, make([]byte, 4096), digest)
	Publish(cross(cur), mediaID, 1, digest)
	if len(Chunk(mediaID, 1, 0)) != 16384 || len(Chunk(mediaID, 1, 21)) != 5464 ||
		!strings.Contains(Manifest(mediaID, 1), `"chunks":22`) {
		t.Fatal("failed maximum size round trip")
	}
}

func TestStorageRecent(cur realm, t *testing.T) {
	defer resetStorage()
	mediaID := fileTestID
	storageAs(storeAlice)
	for i := 10; i <= 30; i++ {
		id := mediaID[:30] + strconv.Itoa(i)
		Begin(cross(cur), id, 0, "f", "text/plain", 5, hashHello)
		Append(cross(cur), id, 1, 0, []byte("hello"), hashHello)
		Publish(cross(cur), id, 1, hashHello)
	}
	oldest := mediaID[:30] + "10"
	newest := mediaID[:30] + "30"
	if strings.Count(Files(), `"id":`) != 20 || strings.Contains(Files(), oldest) ||
		!strings.HasPrefix(Files(), "["+Manifest(newest, 1)+",") || Chunk(oldest, 1, 0) != "aGVsbG8=" {
		t.Fatal("recent list not bounded")
	}
	Begin(cross(cur), oldest, 1, "f", "text/plain", 5, hashHello)
	Append(cross(cur), oldest, 2, 0, []byte("hello"), hashHello)
	Publish(cross(cur), oldest, 2, hashHello)
	if !strings.HasPrefix(Files(), "["+Manifest(oldest, 2)+",") || strings.Count(Files(), `"id":`) != 20 {
		t.Fatal("edit did not refresh listing")
	}
}

func TestOwnedFilesAcrossPages(cur realm, t *testing.T) {
	defer resetStorage()
	storageAs(storeAlice)
	alice := "mine/" + storeAlice.String() + "/"
	bob := "mine/" + storeBob.String() + "/"
	empty := `{"files":[],"more":false}`
	Begin(cross(cur), fileTestID, 0, "draft", "text/plain", 5, hashHello)
	if Render(alice+"0") != empty {
		t.Fatal("unpublished file in owner list")
	}
	Cancel(cross(cur), fileTestID, 1, hashHello)
	prefix := fileTestID[:30]
	for i := 10; i <= 50; i++ {
		if i == 30 && (Render(alice+"0") != `{"files":`+Files()+`,"more":false}` || Render(alice+"1") != empty) {
			t.Fatal("exactly 20 files should fill one page")
		}
		if i == 31 {
			storageAs(storeBob)
		}
		id := prefix + strconv.Itoa(i)
		Begin(cross(cur), id, 0, "f", "text/plain", 5, hashHello)
		Append(cross(cur), id, 1, 0, []byte("hello"), hashHello)
		Publish(cross(cur), id, 1, hashHello)
	}
	if Render(bob+"0") != `{"files":`+Files()+`,"more":false}` || strings.Contains(Files(), storeAlice.String()) {
		t.Fatal("other owner's uploads should replace all recent files")
	}
	var newest []string
	for i := 30; i >= 11; i-- {
		newest = append(newest, Manifest(prefix+strconv.Itoa(i), 1))
	}
	first := `{"files":[` + strings.Join(newest, ",") + `],"more":true}`
	oldest := prefix + "10"
	if Render(alice+"0") != first || Render(alice+"1") != `{"files":[`+Manifest(oldest, 1)+`],"more":false}` {
		t.Fatal("owner history lost or out of order")
	}
	storageAs(storeAlice)
	Begin(cross(cur), oldest, 1, "updated", "text/plain", 5, hashHello)
	Append(cross(cur), oldest, 2, 0, []byte("hello"), hashHello)
	Publish(cross(cur), oldest, 2, hashHello)
	if Render(alice+"0") != first || Render(alice+"1") != `{"files":[`+Manifest(oldest, 2)+`],"more":false}` {
		t.Fatal("revision should replace metadata in place")
	}
	if Render(alice+"2") != empty || Render(alice+"9223372036854775807") != empty {
		t.Fatal("out-of-range page")
	}
}

func TestOwnedFilesInvalidPath(cur realm, t *testing.T) {
	alice := "mine/" + storeAlice.String() + "/"
	for _, path := range []string{"mine", "mine//0", "mine/bad/0", "mine/" + storeAlice.String()[:39] + "a/0",
		alice, alice + "-1", alice + "+1", alice + "01", alice + "x", alice + "0/0", alice + "9223372036854775808"} {
		if Render(path) != "null" {
			t.Fatalf("accepted malformed path %q", path)
		}
	}
}

// Exercise the exported wallet boundary, including direct-call checks before writes.
func storageRejectCall(cur realm, t *testing.T, msg string, f func(realm)) {
	before := Draft(fileTestID)
	storageReject(t, msg, func() { f(cur) })
	if Draft(fileTestID) != before {
		t.Fatal("rejected action changed an upload")
	}
}
func TestStorageWalletBoundary(cur realm, t *testing.T) {
	defer resetStorage()
	storageAs(storeAlice)
	Begin(cross(cur), fileTestID, 0, "f", "text/plain", 5, hashHello)
	storageAs(storeBob)
	storageRejectCall(cross(cur), t, "not file owner", func(cur realm) { Append(cur, fileTestID, 1, 0, []byte("hello"), hashHello) })
	storageRejectCall(cross(cur), t, "not file owner", func(cur realm) { Cancel(cur, fileTestID, 1, hashHello) })
	storageAs(storeAlice)
	Append(cross(cur), fileTestID, 1, 0, []byte("hello"), hashHello)
	storageAs(storeBob)
	storageRejectCall(cross(cur), t, "not file owner", func(cur realm) { Publish(cur, fileTestID, 1, hashHello) })
	storageAs(storeAlice)
	defer testing.SetOriginSend(nil)
	testing.SetOriginSend(chain.Coins{chain.NewCoin("ugnot", 1)})
	storageRejectCall(cross(cur), t, "do not attach funds", func(cur realm) { Publish(cur, fileTestID, 1, hashHello) })
}
