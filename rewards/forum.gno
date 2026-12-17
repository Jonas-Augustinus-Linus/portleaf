package rewards

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"strings"

	"gno.land/r/demo/portleaf/forum"
)

// The canonical compact post cannot be edited after publication. Read its
// author and body from the forum rather than trusting a recipient from the UI.
func author(post, size int64, digest string) address {
	if post <= 0 || post >= 1000000000000 || len(digest) != 64 {
		panic("invalid post")
	}
	encoded := forum.Render("entry/" + n(post))
	raw, err := base64.StdEncoding.DecodeString(encoded)
	fields := strings.SplitN(string(raw), "\n", 7)
	if err != nil || len(fields) != 7 || len(fields[0]) != 40 {
		panic("missing post")
	}
	h := sha256.Sum256([]byte(fields[6]))
	if int64(len(fields[6])) != size || hex.EncodeToString(h[:]) != digest {
		panic("wrong post")
	}
	return address(fields[0])
}
