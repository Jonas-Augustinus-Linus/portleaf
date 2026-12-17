// A separate denomination and permanent gross issuance ceiling for the
// isolated development chain. The v1 balances and history stay separate.
package rewards

import (
	"chain"
	"chain/banker"
	"chain/runtime"
	"chain/runtime/unsafe"
	"strconv"
	"strings"
	"time"
)

var (
	issuer, pool, vault address
	denom               string
	state               ledger
	receipts            = make(map[int64]map[int64]string)
	paid                = make(map[int64]map[address]bool)
	members             = make(map[address]*account)
)

const pageSize = 32

type account struct {
	earned, received, sent, fees, fills int64
}

func init(cur realm) {
	issuer, pool = cur.Previous().Address(), cur.Address()
	vault = chain.DerivePkgSubAddr(cur.PkgPath(), "fees")
	denom = chain.CoinDenom(cur.PkgPath(), "uleaf")
}

func n(v int64) string { return strconv.FormatInt(v, 10) }
func serial() int64    { return state.swaps + state.tips }

func member(who address) *account {
	if members[who] == nil {
		members[who] = &account{}
	}
	return members[who]
}

func checkCall(cur realm, unit string, amount, expected int64) address {
	if runtime.ChainID() != "dev" || !cur.IsCurrent() || !cur.Previous().IsUserCall() {
		panic("direct dev call required")
	}
	sent := unsafe.OriginSend()
	if len(sent) != 1 || sent[0].Denom != unit || sent[0].Amount != amount || amount <= 0 {
		panic("incorrect payment")
	}
	if expected != serial() || expected >= 999999999999 {
		panic("stale quote")
	}
	return cur.Previous().Address()
}

func Seed(cur realm) {
	who := checkCall(cur, "ugnot", seedGnot, 0)
	runtime.AssertOriginCall()
	if who != issuer || state.x != 0 {
		panic("invalid seed")
	}
	b := banker.NewBanker(banker.BankerTypeRealmIssue, cur)
	if b.TotalCoin(denom) != 0 {
		panic("already issued")
	}
	b.IssueCoin(pool, denom, seedLeaf)
	state.x, state.y = seedGnot, seedLeaf
	chain.Emit("RewardsSeed", "amount", n(seedLeaf), "cap", n(maxIssued), "unit", denom)
	record(issuer, "seed", "GNOT", seedGnot, trade{output: seedLeaf}, 0, 0, 0, 0, 0, "-", "-")
}

// Arm and cancel are local UI operations. Only a successful, exact fill
// moves funds and earns rewards. Every fill carries its own reviewed bounds.
func Swap(cur realm, mode, asset string, amount, exact, reward, expected, minimum, after, expires int64) {
	input, output := "ugnot", denom
	if asset == "LEAF" {
		input, output = denom, "ugnot"
	}
	who := checkCall(cur, input, amount, expected)
	runtime.AssertOriginCall()
	t := quote(state, mode, asset, amount)
	guard(state, mode, asset, t, exact, reward, minimum, after, expires, time.Now().Unix())
	send := banker.NewBanker(banker.BankerTypeRealmSend, cur)
	send.SendCoins(pool, who, chain.Coins{{output, t.output}})
	send.SendCoins(pool, vault, chain.Coins{{"ugnot", t.fee}})
	chain.Emit("RewardsFill", "id", n(expected+1), "route", mode, "asset", asset, "in", n(amount), "out", n(t.output), "fee", n(t.fee))
	fees := banker.NewBanker(banker.BankerTypeRealmSend, cur.Sub("fees"))
	fees.SendCoins(vault, pool, chain.Coins{{"ugnot", t.liquidity}})
	chain.Emit("RewardsLiquidity", "added", n(t.liquidity), "total", n(t.next.fees*3/5))
	mint := banker.NewBanker(banker.BankerTypeRealmIssue, cur)
	if t.budget > 0 {
		fees.SendCoins(vault, pool, chain.Coins{{"ugnot", t.budget}})
		send.SendCoins(pool, vault, chain.Coins{{denom, t.burn}})
		mint.RemoveCoin(vault, denom, t.burn)
		chain.Emit("RewardsBurn", "spent", n(t.budget), "burned", n(t.burn))
	}
	if t.reward > 0 {
		mint.IssueCoin(who, denom, t.reward)
	}
	chain.Emit("RewardsCredit", "weight", n(t.credit), "reward", n(t.reward), "issued", n(issued(t.next.credits)), "supply", n(issued(t.next.credits)-t.next.burned))
	a := member(who)
	a.earned += t.reward
	a.fees += t.fee
	a.fills++
	state = t.next
	record(who, mode, asset, amount, t, minimum, after, expires, 0, 0, "-", "-")
}

// Send one small, non-rewarding thank-you directly to a compact forum
// author. Each address can thank the same post only once.
func Thank(cur realm, post, size int64, digest, recipient string, expected int64) {
	who := checkCall(cur, denom, thanks, expected)
	runtime.AssertOriginCall()
	if state.x <= 0 || paid[post][who] {
		panic("already thanked")
	}
	to := author(post, size, digest)
	if to == who || to.String() != recipient {
		panic("wrong author")
	}
	if paid[post] == nil {
		paid[post] = make(map[address]bool)
	}
	paid[post][who] = true
	banker.NewBanker(banker.BankerTypeRealmSend, cur).SendCoins(pool, to, chain.Coins{{denom, thanks}})
	member(who).sent += thanks
	member(to).received += thanks
	state.tips++
	chain.Emit("RewardsThanks", "post", n(post), "bytes", n(size), "recipient", recipient, "digest", digest, "amount", n(thanks))
	record(who, "thanks", "LEAF", thanks, trade{output: thanks}, 0, 0, 0, post, size, recipient, digest)
}

func counters() string {
	s := state
	return strings.Join([]string{n(s.x), n(s.y), n(s.fees), n(s.spent), n(s.burned), n(s.credits),
		n(s.swaps), n(s.last), n(s.limits), n(s.quick), n(s.limitFees), n(s.quickFees), n(s.tips)}, "|")
}

func record(who address, mode, asset string, amount int64, t trade, minimum, after, expires, post, size int64, recipient, digest string) {
	s := state
	b := banker.NewReadonlyBanker()
	if b.TotalCoin(denom) != issued(s.credits)-s.burned || b.GetCoin(pool, denom) != s.y ||
		b.GetCoin(pool, "ugnot") != s.x || b.GetCoin(vault, "ugnot") != s.fees-s.fees*3/5-s.spent ||
		b.GetCoin(vault, denom) != 0 || s.spent > s.fees/5 {
		panic("unbalanced settlement")
	}
	id := serial()
	page := id / pageSize
	if receipts[page] == nil {
		receipts[page] = make(map[int64]string)
	}
	receipts[page][id] = strings.Join([]string{n(id), n(runtime.ChainHeight()), n(time.Now().Unix()),
		who.String(), mode, asset, n(amount), n(t.output), n(t.fee), n(t.liquidity), n(t.budget),
		n(t.burn), n(t.credit), n(t.reward), n(minimum), n(after), n(expires), n(post), n(size), recipient, digest, counters()}, "|")
}

func Render(path string) string {
	p := strings.SplitN(path, "/", 2)
	if len(p) != 2 {
		return ""
	}
	if p[0] == "state" {
		b := banker.NewReadonlyBanker()
		result := []string{"leaf.v2", runtime.ChainID(), pool.String(), vault.String(), issuer.String(), denom,
			counters(), n(b.TotalCoin(denom)), n(b.GetCoin(pool, "ugnot")), n(b.GetCoin(pool, denom)),
			n(b.GetCoin(vault, "ugnot")), n(b.GetCoin(vault, denom))}
		if len(p[1]) == 40 {
			who := address(p[1])
			a := members[who]
			if a == nil {
				a = &account{}
			}
			result = append(result, n(b.GetCoin(who, "ugnot")), n(b.GetCoin(who, denom)), n(a.earned),
				n(a.received), n(a.sent), n(a.fees), n(a.fills))
		}
		return strings.Join(result, "|")
	}
	if p[0] == "thanks" {
		args := strings.SplitN(p[1], "/", 2)
		if len(args) != 2 {
			return ""
		}
		key, err := strconv.ParseInt(args[0], 10, 64)
		if err != nil || key <= 0 {
			return ""
		}
		mine := "0"
		if len(args[1]) == 40 && paid[key][address(args[1])] {
			mine = "1"
		}
		return n(int64(len(paid[key]))) + "|" + mine
	}
	i, err := strconv.ParseInt(p[1], 10, 64)
	if err != nil || i < 0 || i > serial() || state.x == 0 {
		return ""
	}
	if p[0] == "entry" {
		return receipts[i/pageSize][i]
	}
	if p[0] == "recent" {
		rows := []string{}
		for j := i; j >= 0 && j > i-8; j-- {
			rows = append(rows, receipts[j/pageSize][j])
		}
		return strings.Join(rows, "\n")
	}
	return ""
}
