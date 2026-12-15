package leaf

import "testing"

func TestThreshold(t *testing.T) {
	// The test fixture defaults to a 0.01 budget with no expiry.
	x0, y0, collected, paid := initialGnot, initialLeaf, int64(0), int64(0)
	for step := int64(1); step <= 11; step++ {
		q := quote("GNOT", 10000000, x0, y0, collected, paid, step)
		if q.fee != 5000 || q.user <= 0 {
			t.Fatal("fee or output changed")
		}
		if step == 10 {
			if q.budget != 10000 || q.burn != out(10000, x0+10000000-q.fee, y0-q.user) {
				t.Fatal("did not settle the complete balance after the user")
			}
		} else if q.budget != 0 || q.burn != 0 {
			t.Fatal("unfunded or early burn")
		}
		x0, y0 = q.gnot, q.leaf
		collected += q.fee
		paid += q.budget
	}
	if paid != 10000 || collected/5-paid != 1000 {
		t.Fatal("pending after settlement")
	}
}

func TestCrossingAndCarry(t *testing.T) {
	q := quote("GNOT", 12000, initialGnot, initialLeaf, 49999, 0, 7)
	if q.budget != 10001 || q.fee != 6 || q.burn <= 0 {
		t.Fatal("carry or overshoot lost")
	}
	s := quote("LEAF", 100000000, initialGnot, initialLeaf-100000000, 49700, 0, 3)
	if s.budget != (49700+s.fee)/5 || s.budget < target || s.burn == 0 {
		t.Fatal("a sale did not trigger a buyback")
	}
}

func TestDevOnly(cur realm, t *testing.T) {
	who := address("g1rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrnyd42h")
	for _, chain := range []string{"gnoland-1", "test5", "onyx"} {
		testing.SetContext(testing.Context{OriginCaller: who, CurrentRealm: testing.NewUserRealm(who), ChainID: chain})
		rejectPublic(cross(cur), t, func(cur realm) { Seed(cur) })
		rejectPublic(cross(cur), t, func(cur realm) { Swap(cur, "GNOT", 10000000, 995509473, 0) })
	}
}

func rejectPublic(cur realm, t *testing.T, call func(realm)) {
	defer func() {
		if recover() != "direct dev call required" {
			t.Fatal("missing network guard")
		}
	}()
	call(cur)
}
