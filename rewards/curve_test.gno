package rewards

import "testing"

func reject(t *testing.T, run func()) {
	defer func() {
		if recover() == nil {
			t.Fatal("expected rejection")
		}
	}()
	run()
}

func fresh() ledger { return ledger{x: seedGnot, y: seedLeaf} }

func TestSupply(t *testing.T) {
	if issued(0) != seedLeaf || issued(phaseWidth) != 505000000000 || issued(2*phaseWidth) != 752500000000 {
		t.Fatal("wrong halving budgets")
	}
	left := maxIssued - seedLeaf
	for i := int64(0); i <= 40; i++ {
		at := i * phaseWidth
		if issued(at) != maxIssued-left || issued(at+phaseWidth/2) != maxIssued-left+(left-left/2)/2 {
			t.Fatal("integer rounding at era", i)
		}
		if i > 0 && (issued(at-1) > issued(at) || issued(at)-issued(at-1) > 1) {
			t.Fatal("discontinuity at era", i)
		}
		left /= 2
	}
	if issued(maxCounter) != maxIssued || issued(phaseWidth*40-1) != maxIssued-1 {
		t.Fatal("cap or last micro-unit")
	}
	reject(t, func() { issued(-1) })
	reject(t, func() { product(maxCounter, maxCounter, 1) })
}

func TestBoundaryAndRetirement(t *testing.T) {
	s := fresh()
	s.credits = phaseWidth - 16
	s.burned = 1000000
	fill := quote(s, "swap", "GNOT", 64000)
	if fill.credit != 32 || fill.reward != 6 || fill.next.credits != phaseWidth+16 {
		t.Fatal("first half of fill should earn 4, the rest 2")
	}
	s.credits = 40 * phaseWidth
	if quote(s, "swap", "GNOT", 100000000).reward != 0 {
		t.Fatal("burn re-opened minting")
	}
}

func TestNativeFlows(t *testing.T) {
	b := quote(fresh(), "swap", "GNOT", 100000000)
	if b.output != 98666932 || b.fee != 50000 || b.liquidity != 30000 || b.budget != 10000 ||
		b.burn != 9773 || b.reward != 12500 || b.next.y != 9901323295 || b.next.x != 10099990000 {
		t.Fatal("wrong buy or batch price")
	}
	a := quote(b.next, "limit", "LEAF", b.output+b.reward)
	s := a.next
	if s.y != issued(s.credits)-s.burned-a.reward || s.limits != 1 || s.limitFees != a.fee {
		t.Fatal("wrong sale or supply")
	}
	if s.x+s.fees-s.fees*3/5-s.spent+a.output != seedGnot+100000000 || a.output >= 100000000 {
		t.Fatal("GNOT conservation or round trip")
	}
}

func TestPremiumSplitAndDust(t *testing.T) {
	s := fresh()
	for i, mode := range []string{"swap", "limit", "quick"} {
		b := quote(s, mode, "GNOT", 10000000)
		if b.fee != int64(i+1)*5000 || b.credit != 5000 || b.reward != 1250 || b.liquidity != b.fee*3/5 {
			t.Fatal("premium should not multiply rewards")
		}
	}
	var minted, lp, burnt int64
	for i := 1; i <= 10; i++ {
		b := quote(s, "swap", "GNOT", 1000000)
		if (i < 10) != (b.budget == 0) {
			t.Fatal("early or missing burn")
		}
		minted += b.reward
		lp += b.liquidity
		burnt += b.burn
		s = b.next
	}
	if minted != 1250 || lp != 3000 || s.spent != 1000 || burnt != s.burned || s.last != 10 {
		t.Fatal("split orders gained credit or lost carry")
	}
	s = ledger{x: seedGnot * 10, y: seedLeaf}
	tiny := quote(s, "swap", "GNOT", 10000)
	if tiny.credit != 0 || tiny.reward != 0 {
		t.Fatal("dust should not earn")
	}
	if quote(s, "swap", "GNOT", 1000000).credit >= 100 {
		t.Fatal("LEAF leg limit")
	}
}

func TestOrderGuards(t *testing.T) {
	s := fresh()
	s.swaps = 2
	x := quote(s, "quick", "GNOT", 1000000)
	check := func(output, reward, minOut, after, expiry int64) {
		guard(s, "quick", "GNOT", x, output, reward, minOut, after, expiry, 1000)
	}
	check(x.output, x.reward, x.output, 1, 1300)
	reject(t, func() { check(x.output, x.reward, x.output, 2, 1300) })
	reject(t, func() { check(x.output, x.reward, x.output+1, 1, 1300) })
	reject(t, func() { check(x.output-1, x.reward, 1, 1, 1300) })
	reject(t, func() { check(x.output, x.reward+1, 1, 1, 1300) })
	reject(t, func() { check(x.output, x.reward, 1, 1, 1000) })
	reject(t, func() { check(x.output, x.reward, 1, 1, 1601) })
	reject(t, func() { guard(s, "swap", "GNOT", x, x.output, x.reward, 1, 0, 0, 0) })
	reject(t, func() { quote(s, "quick", "LEAF", 1000000) })
	reject(t, func() { quote(s, "free", "GNOT", 1000000) })
	reject(t, func() { quote(s, "swap", "GNOT", 9999) })
	reject(t, func() { quote(s, "swap", "GNOT", 100000001) })
	reject(t, func() { quote(s, "limit", "LEAF", 10000000001) })
}

func checkedNetwork(cur realm, t *testing.T, call func(realm)) {
	defer func() {
		if reason := recover(); reason != "direct dev call required" {
			t.Fatalf("missing network guard: %v", reason)
		}
	}()
	call(cur)
}

func TestIsolatedDevOnly(cur realm, t *testing.T) {
	who := address("g1rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrnyd42h")
	for _, network := range []string{"gnoland-1", "test5", "onyx"} {
		testing.SetContext(testing.Context{OriginCaller: who, CurrentRealm: testing.NewUserRealm(who), ChainID: network})
		checkedNetwork(cross(cur), t, func(cur realm) { Seed(cur) })
		checkedNetwork(cross(cur), t, func(cur realm) { Swap(cur, "swap", "GNOT", 10000, 9964, 1, 0, 0, 0, 0) })
		checkedNetwork(cross(cur), t, func(cur realm) { Thank(cur, 1, 1, "", "", 0) })
	}
}
