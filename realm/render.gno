package portleaf

import (
	"chain/runtime"
	"strconv"
	"strings"
)

// A minimal read surface usable directly with vm/qrender.
func Render(path string) string {
	p := strings.SplitN(strings.Trim(path, "/"), "/", 5)
	if p[0] == "mine" {
		if len(p) != 3 || len(p[1]) != 40 || !strings.HasPrefix(p[1], "g1") || !address(p[1]).IsValid() || len(p[2]) > 19 {
			return "null"
		}
		page, err := strconv.Atoi(p[2])
		if err != nil || page < 0 || strconv.Itoa(page) != p[2] {
			return "null"
		}
		return ownerFiles(address(p[1]), page)
	}
	if p[0] == "state" && len(p) == 2 {
		owner := p[1]
		if owner == "-" {
			owner = ""
		}
		return `{"chain":` + strconv.Quote(runtime.ChainID()) +
			`,"height":` + strconv.FormatInt(runtime.ChainHeight(), 10) +
			`,"swap":` + SwapJSON(owner) + `,"files":` + Files() + "}"
	}
	if len(p) == 2 && p[0] == "record" {
		id, err := strconv.ParseInt(p[1], 10, 64)
		if err != nil {
			return "null"
		}
		return SwapRecord(id)
	}
	if len(p) == 3 && p[0] == "quote" {
		amount, err := strconv.ParseInt(p[2], 10, 64)
		if err != nil {
			return "null"
		}
		return strconv.FormatInt(Quote(p[1], amount), 10)
	}
	if len(p) == 3 && p[0] == "manifest" {
		rev, err := strconv.Atoi(p[2])
		if err != nil {
			return "null"
		}
		return Manifest(p[1], rev)
	}
	if len(p) == 4 && p[0] == "chunk" {
		rev, e := strconv.Atoi(p[2])
		idx, f := strconv.Atoi(p[3])
		if e != nil || f != nil {
			return ""
		}
		return Chunk(p[1], rev, idx)
	}
	return "# Portleaf\n\nPublic media and a two-token development pool. Use only test data.\n\n" + Files()
}
