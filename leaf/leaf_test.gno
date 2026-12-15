package leaf

import "testing"

func TestTwoSidedSwap(t *testing.T) {
	buy := quote("GNOT", 10000000, initialGnot, initialLeaf, 0)
	if buy.user != 995509473 || buy.fee != 5000 || buy.budget != 1000 || buy.burn != 99501 ||
		buy.gnot != 10009996000 || buy.leaf != 999004391026 {
		t.Fatal("purchase or second price")
	}
	sell := quote("LEAF", 100000000, buy.gnot, buy.leaf, buy.fee)
	if sell.user != 998392 || sell.fee != 499 || sell.budget != 99 || sell.burn != 9852 ||
		sell.gnot != 10008997208 || sell.leaf != 999104381174 {
		t.Fatal("sale or second price")
	}
	if sell.leaf+buy.user-100000000+buy.burn+sell.burn != initialLeaf {
		t.Fatal("supply mismatch")
	}
	if sell.gnot+buy.fee+sell.fee-buy.budget-sell.budget+sell.user != initialGnot+10000000 {
		t.Fatal("GNOT mismatch")
	}
}

func TestArithmeticAndCarry(t *testing.T) {
	if out(10000000000, initialLeaf, initialLeaf) != 9871580343 {
		t.Fatal("overflow")
	}
	first := quote("GNOT", 10000, initialGnot, initialLeaf, 0)
	if first.budget != 1 || first.burn != 99 {
		t.Fatal("wrong minimum")
	}
	large := quote("GNOT", maxGnot, initialGnot, initialLeaf, 0)
	if large.user != 9866693253 || large.burn != 977392 {
		t.Fatal("upper bound")
	}
	carry := quote("GNOT", 12000, initialGnot, initialLeaf, 4)
	if carry.fee != 6 || carry.budget != 2 {
		t.Fatal("fractional carry lost")
	}
}

func reject(t *testing.T, run func()) {
	defer func() {
		if recover() == nil {
			t.Fatal("expected rejection")
		}
	}()
	run()
}

func TestInvalid(t *testing.T) {
	for _, amount := range []int64{-1, 0, 9999, maxGnot + 1, 9223372036854775807} {
		reject(t, func() { quote("GNOT", amount, initialGnot, initialLeaf, 0) })
	}
	reject(t, func() { quote("LEAF", maxLeaf+1, initialGnot, initialLeaf, 0) })
	reject(t, func() { quote("PORT", 10000, initialGnot, initialLeaf, 0) })
	reject(t, func() { quote("GNOT", 10000, 0, 0, 0) })
}

func checkedNetwork(cur realm, t *testing.T, call func(realm)) {
	defer func() {
		if reason := recover(); reason != "direct dev call required" {
			t.Fatalf("missing network guard: %v", reason)
		}
	}()
	call(cur)
}

func TestDevOnly(cur realm, t *testing.T) {
	who := address("g1rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrnyd42h")
	for _, chain := range []string{"gnoland-1", "test5", "onyx"} {
		testing.SetContext(testing.Context{OriginCaller: who, CurrentRealm: testing.NewUserRealm(who), ChainID: chain})
		checkedNetwork(cross(cur), t, func(cur realm) { Seed(cur) })
		checkedNetwork(cross(cur), t, func(cur realm) { Swap(cur, "GNOT", 10000000, 995509473, 0) })
	}
}
