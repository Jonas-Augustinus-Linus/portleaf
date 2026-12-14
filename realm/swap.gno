package portleaf

import (
	"chain/runtime"
	"chain/runtime/unsafe"
	"strconv"
)

// PORT and TIDE are whole-number credits in this dev realm only. There
// are no deposits, transfers, withdrawals, or links to bank assets.
type swapWallet struct {
	port, tide     int64
	trades, lastID int64
}

type swapRecord struct {
	owner       address
	asset       string
	amount, out int64
}

var swapWallets = make(map[address]swapWallet)
var swapRecords = make(map[int64]swapRecord)
var poolPort int64 = 1000000
var poolTide int64 = 2000000
var swapCount, volumePort, volumeTide int64

func swapCaller(cur realm) address {
	if runtime.ChainID() != "dev" {
		panic("local dev chain only")
	}
	if !cur.IsCurrent() || !cur.Previous().IsUserCall() {
		panic("direct wallet call required")
	}
	if len(unsafe.OriginSend()) != 0 {
		panic("do not attach funds")
	}
	return cur.Previous().Address()
}

// Faucet issues one starting balance of both sandbox credits per wallet.
func Faucet(cur realm) {
	who := swapCaller(cur)
	if _, exists := swapWallets[who]; exists {
		panic("tokens already claimed")
	}
	if len(swapWallets) >= 10000 {
		panic("sandbox wallet limit")
	}
	swapWallets[who] = swapWallet{port: 10000, tide: 10000}
}

// Quote rounds down with a 0.30% fee retained by the pool. The faucet cap
// bounds either reserve by 102,000,000. With the input cap below the largest
// numerator is 102,000,000 * 1,000,000 * 997, safely inside signed int64.
func Quote(asset string, amount int64) int64 {
	if amount < 1 || amount > 1000000 {
		panic("invalid swap amount")
	}
	in, out := poolPort, poolTide
	if asset == "TIDE" {
		in, out = poolTide, poolPort
	} else if asset != "PORT" {
		panic("asset must be PORT or TIDE")
	}
	net := amount * 997
	due := out * net / (in*1000 + net)
	if due == 0 {
		panic("amount too small")
	}
	return due
}

// Swap reprices against the latest state before spending any credits.
func Swap(cur realm, asset string, amount, minOut int64) int64 {
	who := swapCaller(cur)
	account, claimed := swapWallets[who]
	if !claimed {
		panic("claim sandbox tokens first")
	}
	if minOut < 1 {
		panic("invalid minimum output")
	}
	due := Quote(asset, amount)
	if due < minOut {
		panic("minimum output not met")
	}
	if asset == "PORT" {
		if amount > account.port {
			panic("insufficient balance")
		}
		account.port -= amount
		account.tide += due
		poolPort += amount
		poolTide -= due
		volumePort += amount
	} else {
		if amount > account.tide {
			panic("insufficient balance")
		}
		account.tide -= amount
		account.port += due
		poolTide += amount
		poolPort -= due
		volumeTide += amount
	}
	swapCount++
	swapRecords[swapCount] = swapRecord{owner: who, asset: asset, amount: amount, out: due}
	account.trades++
	account.lastID = swapCount
	swapWallets[who] = account
	return due
}

// SwapRecord returns one settled trade by global ID, or null for a missing ID.
func SwapRecord(id int64) string {
	trade, ok := swapRecords[id]
	if !ok {
		return "null"
	}
	return `{"id":` + strconv.FormatInt(id, 10) +
		`,"owner":` + strconv.Quote(trade.owner.String()) +
		`,"asset":` + strconv.Quote(trade.asset) +
		`,"amount":` + strconv.FormatInt(trade.amount, 10) +
		`,"out":` + strconv.FormatInt(trade.out, 10) + `}`
}

// SwapJSON reports pool-wide input volume for each asset and the selected
// wallet's last trade. Unknown addresses show zero balances.
func SwapJSON(owner string) string {
	account, claimed := swapWallets[address(owner)]
	last := swapRecords[account.lastID]
	return `{"port":` + strconv.FormatInt(account.port, 10) +
		`,"tide":` + strconv.FormatInt(account.tide, 10) +
		`,"claimed":` + strconv.FormatBool(claimed) +
		`,"poolPort":` + strconv.FormatInt(poolPort, 10) +
		`,"poolTide":` + strconv.FormatInt(poolTide, 10) +
		`,"feeBps":30,"swaps":` + strconv.FormatInt(swapCount, 10) +
		`,"volumePort":` + strconv.FormatInt(volumePort, 10) +
		`,"volumeTide":` + strconv.FormatInt(volumeTide, 10) +
		`,"mySwaps":` + strconv.FormatInt(account.trades, 10) +
		`,"lastId":` + strconv.FormatInt(account.lastID, 10) +
		`,"lastIn":"` + last.asset +
		`","lastAmount":` + strconv.FormatInt(last.amount, 10) +
		`,"lastOut":` + strconv.FormatInt(last.out, 10) + `}`
}
