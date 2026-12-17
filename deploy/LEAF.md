# Original LEAF v1 pool

This page documents existing v1 installations and disposable v1 fixtures. See the [isolated comparison lab](REWARDS.md) for progressive issuance.

The [Transparency page](http://127.0.0.1:8188/#leaf/v1) reads a third realm on the journal worker's own Gno chain. Each installation has a different signed history, treasury, users and balances, even though the package path and the chain ID `dev` are identical. A disposable local preview loses state on shutdown. Disk-backed installations preserve it until the ledger is replaced or reset.

There is no public token, redemption, financial return or external swap routing. These values exercise the accounting. The page has no mainnet or Onyx signing path.

## One issuance

The [Gno source](../leaf/leaf.gno) derives the issuer from the installing address. Only this address can call `Seed` once. It deposits 10,000 TEST GNOT and issues the full 1,000,000 LEAF into the pool. Both use six decimal places. Native LEAF is denominated in `/gno.land/r/demo/portleaf/leaf:uleaf`. Receipt zero records that call. There is no LP mint, team allocation, withdrawal or subsequent issuance method.

A separate, opt-in test wallet receives 1,000 TEST GNOT from the dev treasury. This is a transfer of existing test coins. The worker holds the key. An HTTP-only, same-site cookie (`leafpool`) selects a single signer. Its digest is kept in a dedicated SQLite table with the normal inactivity limit. Deleting the cookie can prevent further access. The signer and swap details are visible to others on that installation.

## Two trades per transaction

One unit below means one millionth of the named asset. Integer division always rounds down. The product uses a 128-bit intermediate on Gno and BigInt in the browser.

1. The origin must be a direct dev wallet call, paying exactly the reviewed amount in the input denomination. The last swap number and exact output must match. A changed quote requires fresh approval.
2. For each pool trade, output is `floor(997 × input × reserveOut / (1000 × reserveIn + 997 × input))`. The full pool input becomes part of the new reserve. The difference from a fee-free exchange stays in the pool.
3. The app takes 0.05% once in TEST GNOT. Buying LEAF deducts `floor(input / 2000)` before exchanging. Selling deducts `floor(grossOutput / 2000)` after exchanging. The user is paid and the fee moves from the pool to the `fees` sub-account.
4. Let F be cumulative fees. This experiment assumes zero operating expenses. Incremental buyback spending is `floor(F_after / 5) − floor(F_before / 5)`. This carries fractions across swaps. The vault pays that amount to the pool at the **post-user** reserves, including the same 0.30% pool fee. There is no second app fee.
5. The purchased LEAF moves to the vault and is burned there with `RemoveCoin`. The VM checks native supply, both pool balances and both vault balances before committing. A failure cannot leave a partial swap or a separate burn pending.

Both reserved amounts remain in one locked vault. The operations allocation is `floor(F / 2)` and the liquidity allocation is the remaining balance after operations and buybacks. A one-unit rounding difference is possible. No reserved funds have been added to liquidity or paid to a team.

The pool accepts up to 100 TEST GNOT or 10,000 LEAF per swap. The TEST GNOT side must be worth at least 0.01 before the app fee and the buyback must yield at least one micro-LEAF. Small residual balances can fall below this threshold. The user pays a separate fixed 0.015 TEST GNOT network fee and a storage deposit of at most 0.2 TEST GNOT. The mined receipt includes the actual deposit. Both amounts are excluded from app revenue.

## Reproduce the reference run

Use the disposable v1 fixture in `python3 -B tools/check_leaf.py --browser`. A running shared pool may give different results.

| Trade | User receives | App fee in TEST GNOT | Spent in TEST GNOT | LEAF burned | LEAF remaining |
| --- | ---: | ---: | ---: | ---: | ---: |
| 10 TEST GNOT in | 995.509473 LEAF | 0.005000 | 0.001000 | 0.099501 | 999,999.900499 |
| 100 LEAF in | 0.998392 TEST GNOT | 0.000499 | 0.000099 | 0.009852 | 999,999.890647 |

After these calls the pool holds 999,104.381174 LEAF and the user holds 895.509473. The vault holds 0 LEAF and 0.004400 TEST GNOT. The supply decrease equals 0.109353 LEAF. Every receipt records its own amounts, so a later trade does not change the reference.

Use **Save JSON** from any receipt. In the source directory, run the following with the saved file.

```sh
python3 -B leaf_audit.py /path/to/receipt.json
```

The [reader](../leaf_node.py) retrieves the exact block and successful execution from the loopback node. It compares the signed call, ordered bank transfers, events, expected price and reserve transitions. The browser independently checks the hash, message, fee, transfers and calculations. A downloaded receipt can demonstrate internal consistency. It cannot authenticate chain inclusion on its own. A server operator controls this single-validator chain.

## Installation and verification

Fresh disk-backed journals now include the forum and leave LEAF unprovisioned. Keep v1 recovery limited to installations that already used v1. For an existing journal, follow the [upgrade and backup steps](JOURNAL.md#upgrade-an-existing-journal). Use one installation at a time. Keep its matching systemd unit, runtime, keys and data. Include `leaf/`, `leaf_node.py`, `leaf_audit.py` and `realm_source.py` in both worker and dashboard releases.

With the journal stopped and a verified cold backup, use that installation's `ledgerctl journal add-leaf`. This checks the old records, installs the source and seeds only if needed. It compares the old journal across a restart, replays LEAF receipts against the bank, then saves another cold backup. A repeat verifies the existing pool. An ordinary service start verifies the installed package and cannot issue a replacement. A snapshot from before LEAF needs the same explicit upgrade.

After restart, confirm that an anonymous read of `/journal/leaf/state` returns `dev`, persistence, no address and no new cookie. Compare receipt `/journal/leaf/receipt/0` with the seed. The two write routes are `/journal/leaf/start` and `/journal/leaf/swap` and require same-origin JSON with the journal header. A timeout has an unknown outcome. Check the latest receipts and signer balance before retrying. Never replay a submitted trade automatically.

With the matching binaries available, run `python3 -B tools/check_leaf.py --boundary` to test invalid calls, simultaneous orders, 34 signed swaps across a storage boundary, hard-stop recovery, repeat provisioning and cold restore. This harness only creates throwaway local chains. Run `python3 -B tools/check_leaf.py --browser` for legacy saved JSON, changed quotes and receipt checks.
