// A test-only variant for tools/compare_leaf.py. Install only on a fresh
// loopback dev node. The serving package in leaf/ remains unchanged.
// No admin withdrawal, second mint, LP token, or outside price feed.
package leaf

import (
	"chain"
	"chain/banker"
	"chain/runtime"
	"chain/runtime/unsafe"
	"math/bits"
	"strconv"
	"strings"
	"time"
)

const (
	initialGnot int64 = 10000000000
	initialLeaf int64 = 1000000000000
	maxGnot     int64 = 100000000
	maxLeaf     int64 = 10000000000
	pageSize          = 32
	// The runner sets these two constants before installing the package.
	target   int64 = 10000
	maxSwaps int64 = 0
)

var (
	issuer   address
	pool     address
	vault    address
	denom    string
	x        int64
	y        int64
	fees     int64
	burned   int64
	count    int64
	spent    int64
	lastBuy  int64
	receipts = make(map[int64]map[int64]string)
)

func init(cur realm) {
	issuer = cur.Previous().Address()
	pool = cur.Address()
	vault = chain.DerivePkgSubAddr(cur.PkgPath(), "fees")
	denom = chain.CoinDenom(cur.PkgPath(), "uleaf")
}

func n(v int64) string { return strconv.FormatInt(v, 10) }

func checkCall(cur realm, unit string, amount int64) {
	if runtime.ChainID() != "dev" || !cur.IsCurrent() || !cur.Previous().IsUserCall() {
		panic("direct dev call required")
	}
	sent := unsafe.OriginSend()
	if len(sent) != 1 || sent[0].Denom != unit || sent[0].Amount != amount || amount <= 0 {
		panic("incorrect payment")
	}
}

// Seed is only available to the deployer, once, with the exact reserve.
func Seed(cur realm) {
	checkCall(cur, "ugnot", initialGnot)
	runtime.AssertOriginCall()
	if cur.Previous().Address() != issuer || x != 0 {
		panic("invalid seed")
	}
	b := banker.NewBanker(banker.BankerTypeRealmIssue, cur)
	if b.TotalCoin(denom) != 0 {
		panic("supply exists")
	}
	b.IssueCoin(pool, denom, initialLeaf)
	x, y = initialGnot, initialLeaf
	chain.Emit("LeafMint", "amount", n(initialLeaf), "unit", denom)
	record(issuer, "seed", initialGnot, initialLeaf, 0, 0, 0)
}

// Floor once at the end. 128-bit product, 0.30% retained in pool.
// All callers bound reserves/inputs to at most 10^12 micro-units.
func out(in, reserveIn, reserveOut int64) int64 {
	net := uint64(in) * 997
	hi, lo := bits.Mul64(net, uint64(reserveOut))
	q, _ := bits.Div64(hi, lo, uint64(reserveIn)*1000+net)
	return int64(q)
}

type trade struct {
	user   int64
	fee    int64
	budget int64
	burn   int64
	gnot   int64
	leaf   int64
}

// The 5 bps app fee applies once on the GNOT leg. Round the 20%
// allocation cumulatively to carry fractional micro-GNOT between swaps.
// Price the second trade against the reserves AFTER paying the user.
func quote(asset string, amount, rx, ry, collected, paid, age int64) trade {
	if amount <= 0 || rx <= 0 || ry <= 0 || rx > initialLeaf || ry > initialLeaf {
		panic("invalid amount or reserves")
	}
	var t trade
	if asset == "GNOT" && amount <= maxGnot {
		t.fee = amount / 2000
		net := amount - t.fee
		t.user = out(net, rx, ry)
		rx += net
		ry -= t.user
	} else if asset == "LEAF" && amount <= maxLeaf {
		gross := out(amount, ry, rx)
		t.fee = gross / 2000
		t.user = gross - t.fee
		ry += amount
		rx -= gross
	} else {
		panic("invalid input")
	}
	if t.fee < 5 || t.user <= 0 || ry > initialLeaf || rx > initialLeaf {
		panic("outside pool limits")
	}
	// Floor the cumulative allocation once. The vault also owns the
	// liquidity and operations reserves, which cannot be spent here.
	available := (collected+t.fee)/5 - paid
	if available <= 0 || age <= 0 {
		panic("bad accrual")
	}
	if available >= target || (maxSwaps > 0 && age >= maxSwaps) {
		t.budget = available
		t.burn = out(available, rx, ry)
		if t.burn <= 0 {
			panic("dust")
		}
	}
	t.gnot = rx + t.budget
	t.leaf = ry - t.burn
	if t.leaf <= 0 || t.gnot > initialLeaf {
		panic("outside pool limits")
	}
	return t
}

// A stale quote cannot fill. The payment, payout, vault funding, second
// swap and native supply change commit together or all are rolled back.
func Swap(cur realm, asset string, amount, minimum, expected int64) {
	input, output := "ugnot", denom
	if asset == "LEAF" {
		input, output = denom, "ugnot"
	}
	checkCall(cur, input, amount)
	runtime.AssertOriginCall()
	if expected != count {
		panic("stale quote")
	}
	t := quote(asset, amount, x, y, fees, spent, count+1-lastBuy)
	if minimum != t.user {
		panic("quote mismatch")
	}
	who := cur.Previous().Address()
	send := banker.NewBanker(banker.BankerTypeRealmSend, cur)
	send.SendCoins(pool, who, chain.Coins{{output, t.user}})
	send.SendCoins(pool, vault, chain.Coins{{"ugnot", t.fee}})
	chain.Emit("LeafSwap", "id", n(count+1), "input", asset, "amount", n(amount), "output", n(t.user), "fee", n(t.fee))
	if t.budget != 0 {
		buy := banker.NewBanker(banker.BankerTypeRealmSend, cur.Sub("fees"))
		buy.SendCoins(vault, pool, chain.Coins{{"ugnot", t.budget}})
		send.SendCoins(pool, vault, chain.Coins{{denom, t.burn}})
		chain.Emit("LeafBuyback", "spent", n(t.budget), "bought", n(t.burn))
		banker.NewBanker(banker.BankerTypeRealmIssue, cur).RemoveCoin(vault, denom, t.burn)
		spent += t.budget
		if maxSwaps > 0 {
			lastBuy = count + 1
		}
	}
	x, y = t.gnot, t.leaf
	fees += t.fee
	burned += t.burn
	count++
	if t.budget != 0 {
		chain.Emit("LeafBurn", "burned", n(t.burn), "supply", n(initialLeaf-burned))
	} else {
		chain.Emit("LeafQueued", "pending", n(fees/5-spent), "target", n(target))
	}
	record(who, asset, amount, t.user, t.fee, t.budget, t.burn)
}

func record(who address, asset string, amount, output, fee, budget, burn int64) {
	b := banker.NewReadonlyBanker()
	if b.TotalCoin(denom) != initialLeaf-burned || b.GetCoin(pool, denom) != y ||
		b.GetCoin(pool, "ugnot") != x || spent > fees/5 || fees/5-spent >= target || b.GetCoin(vault, "ugnot") != fees-spent || b.GetCoin(vault, denom) != 0 {
		panic("unbalanced settlement")
	}
	page := count / pageSize
	if receipts[page] == nil {
		receipts[page] = make(map[int64]string)
	}
	receipts[page][count] = strings.Join([]string{
		n(count), n(runtime.ChainHeight()), n(time.Now().Unix()), who.String(), asset, n(amount),
		n(output), n(fee), n(budget), n(burn), n(x), n(y), n(fees), n(burned),
	}, "|")
}

// Bounded, machine-readable views. The bank fields are independent of the
// reserve counters. Receipt 0 is the initial supply and deposit.
func Render(path string) string {
	p := strings.SplitN(path, "/", 2)
	if len(p) != 2 {
		return ""
	}
	if p[0] == "state" {
		b := banker.NewReadonlyBanker()
		fields := []string{"leaf.v1", runtime.ChainID(), pool.String(), vault.String(), issuer.String(), denom,
			n(count), n(x), n(y), n(fees), n(burned), n(b.TotalCoin(denom)), n(b.GetCoin(pool, "ugnot")),
			n(b.GetCoin(pool, denom)), n(b.GetCoin(vault, "ugnot")), n(b.GetCoin(vault, denom))}
		if p[1] != "-" && len(p[1]) == 40 {
			who := address(p[1])
			fields = append(fields, n(b.GetCoin(who, "ugnot")), n(b.GetCoin(who, denom)))
		}
		return strings.Join(fields, "|")
	}
	id, err := strconv.ParseInt(p[1], 10, 64)
	if err != nil || id < 0 || id > count || x == 0 {
		return ""
	}
	if p[0] == "entry" {
		return receipts[id/pageSize][id]
	}
	if p[0] == "recent" {
		rows := []string{}
		for i := id; i >= 0 && i > id-8; i-- {
			rows = append(rows, receipts[i/pageSize][i])
		}
		return strings.Join(rows, "\n")
	}
	return ""
}
