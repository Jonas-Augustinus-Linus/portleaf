package portleaf

import (
	"chain"
	"strings"
	"testing"
	"time"
)

const portAlice = address("g1rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrnyd42h")
const portBob = address("g199999999999999999999999999999999umx8jt")

// Gno runs tests in one realm. Restore the pool between scenarios.
func resetSwapState() {
	swapWallets = make(map[address]swapWallet)
	swapRecords = make(map[int64]swapRecord)
	poolPort, poolTide = 1000000, 2000000
	swapCount, volumePort, volumeTide = 0, 0, 0
}

func swapContext(who address, chainID string) {
	testing.SetContext(testing.Context{
		OriginCaller: who, CurrentRealm: testing.NewUserRealm(who), ChainID: chainID,
		Height: 100, Time: time.Unix(1777777777, 0),
	})
}

// Catch expected panics inside the target realm, before unwinding the crossing.
func swapReject(cur realm, t *testing.T, reason string, call func(realm)) {
	t.Helper()
	before := SwapJSON(portAlice.String())
	func() {
		defer func() {
			if v := recover(); v != reason {
				t.Fatalf("got %v, want panic %s", v, reason)
			}
		}()
		call(cur)
	}()
	if SwapJSON(portAlice.String()) != before {
		t.Fatal("failed transaction changed the pool or account")
	}
}

func TestSwapQuoteAndHistory(cur realm, t *testing.T) {
	defer resetSwapState()
	swapContext(portAlice, "dev")
	if SwapJSON(portAlice.String()) != `{"port":0,"tide":0,"claimed":false,"poolPort":1000000,"poolTide":2000000,"feeBps":30,"swaps":0,"volumePort":0,"volumeTide":0,"mySwaps":0,"lastId":0,"lastIn":"","lastAmount":0,"lastOut":0}` {
		t.Fatal("unexpected starting pool or balances")
	}
	Faucet(cross(cur))
	initial := SwapJSON(portAlice.String())
	if Quote("PORT", 1000) != 1992 || Quote("TIDE", 1000) != 498 {
		t.Fatal("incorrect fee or reserve orientation")
	}
	if SwapJSON(portAlice.String()) != initial {
		t.Fatal("quote mutated state")
	}
	if Swap(cross(cur), "PORT", 1000, 1992) != 1992 {
		t.Fatal("expected exact quoted output")
	}
	if SwapJSON(portAlice.String()) != `{"port":9000,"tide":11992,"claimed":true,"poolPort":1001000,"poolTide":1998008,"feeBps":30,"swaps":1,"volumePort":1000,"volumeTide":0,"mySwaps":1,"lastId":1,"lastIn":"PORT","lastAmount":1000,"lastOut":1992}` {
		t.Fatal("first trade does not reconcile")
	}
	if Swap(cross(cur), "TIDE", 1992, 990) != 994 {
		t.Fatal("reverse trade ignored updated reserves or fees")
	}
	if SwapJSON(portAlice.String()) != `{"port":9994,"tide":10000,"claimed":true,"poolPort":1000006,"poolTide":2000000,"feeBps":30,"swaps":2,"volumePort":1000,"volumeTide":1992,"mySwaps":2,"lastId":2,"lastIn":"TIDE","lastAmount":1992,"lastOut":994}` {
		t.Fatal("reverse swap or volume mismatch")
	}
}

func TestSwapStaleQuoteAndWalletIsolation(cur realm, t *testing.T) {
	defer resetSwapState()
	swapContext(portAlice, "dev")
	Faucet(cross(cur))
	old := Quote("PORT", 1000)
	swapContext(portBob, "dev")
	Faucet(cross(cur))
	Swap(cross(cur), "PORT", 1000, old)
	swapContext(portAlice, "dev")
	if SwapJSON(portAlice.String()) != `{"port":10000,"tide":10000,"claimed":true,"poolPort":1001000,"poolTide":1998008,"feeBps":30,"swaps":1,"volumePort":1000,"volumeTide":0,"mySwaps":0,"lastId":0,"lastIn":"","lastAmount":0,"lastOut":0}` {
		t.Fatal("another wallet's trade affected this wallet")
	}
	swapReject(cross(cur), t, "minimum output not met", func(cur realm) { Swap(cur, "PORT", 1000, old) })
	if Swap(cross(cur), "PORT", 1000, 1988) != 1988 {
		t.Fatal("updated quote should settle")
	}
}

func TestSwapRecordLedger(cur realm, t *testing.T) {
	defer resetSwapState()
	swapContext(portAlice, "dev")
	Faucet(cross(cur))
	if SwapRecord(-1) != "null" || SwapRecord(0) != "null" || SwapRecord(1) != "null" {
		t.Fatal("a faucet claim should not create any swap records")
	}
	Swap(cross(cur), "PORT", 1000, 1992)
	swapContext(portBob, "dev")
	Faucet(cross(cur))
	swapReject(cross(cur), t, "minimum output not met", func(cur realm) { Swap(cur, "TIDE", 1992, 995) })
	if SwapRecord(2) != "null" {
		t.Fatal("a rejected swap created a record")
	}
	Swap(cross(cur), "TIDE", 1992, 994)
	swapContext(portAlice, "dev")
	Swap(cross(cur), "PORT", 500, 996)
	if SwapRecord(1) != `{"id":1,"owner":"`+portAlice.String()+`","asset":"PORT","amount":1000,"out":1992}` ||
		SwapRecord(2) != `{"id":2,"owner":"`+portBob.String()+`","asset":"TIDE","amount":1992,"out":994}` ||
		SwapRecord(3) != `{"id":3,"owner":"`+portAlice.String()+`","asset":"PORT","amount":500,"out":996}` ||
		SwapRecord(4) != "null" {
		t.Fatal("swap records must preserve each successful trade with consecutive global IDs")
	}
	if !strings.Contains(SwapJSON(portAlice.String()), `"mySwaps":2,"lastId":3,"lastIn":"PORT"`) ||
		!strings.Contains(SwapJSON(portBob.String()), `"mySwaps":1,"lastId":2,"lastIn":"TIDE"`) {
		t.Fatal("each wallet must reference its own last swap ID")
	}
}

func TestSwapValidation(cur realm, t *testing.T) {
	defer resetSwapState()
	swapContext(portAlice, "dev")
	swapReject(cross(cur), t, "claim sandbox tokens first", func(cur realm) { Swap(cur, "PORT", 10, 1) })
	Faucet(cross(cur))
	swapReject(cross(cur), t, "tokens already claimed", func(cur realm) { Faucet(cur) })
	swapReject(cross(cur), t, "insufficient balance", func(cur realm) { Swap(cur, "TIDE", 10001, 1) })
	swapReject(cross(cur), t, "invalid minimum output", func(cur realm) { Swap(cur, "PORT", 100, 0) })
	swapReject(cross(cur), t, "invalid minimum output", func(cur realm) { Swap(cur, "PORT", 100, -1) })
	swapReject(cross(cur), t, "amount too small", func(cur realm) { Swap(cur, "TIDE", 1, 1) })
	for _, asset := range []string{"", "port", "ugnot", "PORT "} {
		swapReject(cross(cur), t, "asset must be PORT or TIDE", func(cur realm) { Quote(asset, 25) })
	}
	for _, amount := range []int64{0, -1, 1000001, 9223372036854775807} {
		swapReject(cross(cur), t, "invalid swap amount", func(cur realm) { Quote("PORT", amount) })
	}
}

func TestSwapSandboxOnly(cur realm, t *testing.T) {
	defer resetSwapState()
	for _, network := range []string{"gnoland-1", "onyx-1", "devnet"} {
		swapContext(portAlice, network)
		swapReject(cross(cur), t, "local dev chain only", func(cur realm) { Faucet(cur) })
		swapReject(cross(cur), t, "local dev chain only", func(cur realm) { Swap(cur, "PORT", 100, 1) })
	}
	swapContext(portAlice, "dev")
	defer testing.SetOriginSend(nil)
	testing.SetOriginSend(chain.Coins{chain.NewCoin("ugnot", 1)})
	swapReject(cross(cur), t, "do not attach funds", func(cur realm) { Faucet(cur) })
	swapReject(cross(cur), t, "do not attach funds", func(cur realm) { Swap(cur, "PORT", 100, 1) })
}
