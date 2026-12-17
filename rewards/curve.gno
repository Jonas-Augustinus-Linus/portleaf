// All amounts are integer millionths. Gross issuance never falls when a
// buyback burns coins. No other method can mint LEAF.
package rewards

import "math/bits"

const (
	// Fixed at build time. A unit comparison must scale fees in LEAF and both LEAF limits together.
	units      int64 = 1
	maxIssued  int64 = 1000000000000 * units
	seedLeaf   int64 = 10000000000 * units
	seedGnot   int64 = 10000000000
	maxReserve int64 = 1000000000000 * units
	phaseWidth int64 = 1980000000000
	maxCounter int64 = 9007199254740991
	minLeg     int64 = 10000
	target     int64 = 10000
	timeout    int64 = 10
	thanks     int64 = 1000 * units
)

func product(a, b, d int64) int64 {
	if a < 0 || b < 0 || d <= 0 {
		panic("bad product")
	}
	hi, lo := bits.Mul64(uint64(a), uint64(b))
	if hi >= uint64(d) {
		panic("product overflow")
	}
	q, _ := bits.Div64(hi, lo, uint64(d))
	if q > uint64(maxCounter) {
		panic("result overflow")
	}
	return int64(q)
}

// The first interval unlocks exactly half the unissued coins. Every next
// interval halves the remaining budget, rounding the final micro-unit up.
// The cumulative function prices even a fill across a boundary exactly.
func issued(credits int64) int64 {
	if credits < 0 || credits > maxCounter {
		panic("bad credit")
	}
	era := credits / phaseWidth
	if era >= 53 {
		return maxIssued
	}
	left := (maxIssued - seedLeaf) >> uint(era)
	released := product(credits%phaseWidth, left-left/2, phaseWidth)
	return maxIssued - left + released
}

type ledger struct {
	x, y, fees, spent, burned, credits                     int64
	swaps, last, limits, quick, limitFees, quickFees, tips int64
}

type trade struct {
	output, fee, liquidity, budget, burn, credit, reward int64
	next                                                 ledger
}

func rate(mode string) int64 {
	switch mode {
	case "swap":
		return 5
	case "limit":
		return 10
	case "quick":
		return 15
	}
	panic("bad route")
}

func out(amount, x, y int64) int64 {
	if amount < 0 || amount > 10000000000*units || x < 1 || y < 1 || x > maxReserve || y > maxReserve {
		panic("bad reserves")
	}
	return product(amount*997, y, 1000*x+amount*997)
}

// The common fee alone can earn rewards. Cap its credit at one thousandth
// of the normalized LEAF leg, limiting issuance to at most 2.5 bps of LEAF volume in
// the first interval, subject to cumulative integer rounding.
func quote(s ledger, mode, asset string, amount int64) trade {
	bps := rate(mode)
	if amount <= 0 || s.x < 1 || s.y < 1 || s.y > issued(s.credits)-s.burned ||
		s.fees < 0 || s.fees > maxCounter-2000000000 || s.credits > maxCounter-2000000000 {
		panic("bad pool")
	}
	var t trade
	var g, l int64
	rx, ry := s.x, s.y
	if asset == "GNOT" && amount <= 100000000 {
		g = amount
		t.fee = g * bps / 10000
		l = out(g-t.fee, rx, ry)
		t.output = l
		rx += g - t.fee
		ry -= l
	} else if asset == "LEAF" && amount <= 10000000000*units && mode != "quick" {
		l = amount
		g = out(l, ry, rx)
		t.fee = g * bps / 10000
		t.output = g - t.fee
		rx -= g
		ry += l
	} else {
		panic("bad input")
	}
	if g < minLeg || t.output <= 0 || rx <= 0 || ry <= 0 || rx > maxReserve || ry > issued(s.credits)-s.burned {
		panic("trade outside limits")
	}
	t.credit = g / 2000
	if t.credit > l/(1000*units) {
		t.credit = l / (1000 * units)
	}
	t.reward = issued(s.credits+t.credit) - issued(s.credits)
	s.credits += t.credit
	t.liquidity = (s.fees+t.fee)*3/5 - s.fees*3/5
	s.fees += t.fee
	s.swaps++
	if mode == "limit" {
		s.limits++
		s.limitFees += t.fee
	}
	if mode == "quick" {
		s.quick++
		s.quickFees += t.fee
	}
	// The GNOT contribution becomes an actual locked pool reserve before
	// the batch purchase. Only the unspent 20% is eligible to be burned.
	rx += t.liquidity
	available := s.fees/5 - s.spent
	if available > 0 && (available >= target || s.swaps-s.last >= timeout) {
		bought := out(available, rx, ry)
		if bought > 0 {
			t.budget, t.burn = available, bought
			s.last = s.swaps
			s.spent += available
			s.burned += bought
		}
	}
	s.x, s.y = rx+t.budget, ry-t.burn
	if s.x > maxReserve || s.y <= 0 || s.y > issued(s.credits)-s.burned || s.spent > s.fees/5 {
		panic("bad result")
	}
	t.next = s
	return t
}

func guard(s ledger, mode, asset string, t trade, exact, reward, minimum, after, expires, now int64) {
	if exact != t.output || t.reward != reward {
		panic("quote changed")
	}
	if mode == "swap" {
		if minimum != 0 || after != 0 || expires != 0 {
			panic("unexpected condition")
		}
		return
	}
	if minimum <= 0 || exact < minimum || after < 0 || after > s.swaps ||
		expires <= now || expires > now+600 || (mode == "quick" && (asset != "GNOT" || after == s.swaps)) {
		panic("order conditions not met")
	}
}
