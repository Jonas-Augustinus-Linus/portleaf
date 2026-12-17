# LEAF issuance comparison

**No cap is selected.** Use disposable Gno ledgers only. The production-facing management command has no v2 installation action. A plain disk journal initialization leaves both LEAF pools absent. A worker only opens the pools marked in its existing ledger.

## Compare the three scales

Use Python 3.11+ from the repository root. For new chain runs use the [local development tools](../README.md) with matching Gno binaries. The source workspace resolves the forum import in `rewards`. Report generation and offline replay need only the Python standard library.

```sh
python3 -B tools/compare_caps.py --proofs --out trials.json
python3 -B tools/compare_caps.py --verify trials.json
python3 -B tools/flow_lab.py --out flow.csv
python3 -B tools/supply_report.py trials.json report
node tests/supply-report.cjs report
```

Pick unused output names. The last command uses the Playwright, Chrome and axe-core setup documented in the root README. The generated Korean HTML embeds all comparison data. The CSV next to it gives one row per actual dev transaction. The separate flow CSV contains integer millionths for monetary amounts and plain counts for `units` and `fills`. Every run generates new ephemeral identities and transaction IDs.

Open the local [Transparency page](http://127.0.0.1:8188/#leaf) after starting `python3 -B tools/local_dev.py` to try the 1 million reference fixture. Neither the simulator nor the HTTP API changes pool constants. Only the isolated Python test harness substitutes the other constants, in memory, before creating each package. The comparison does not reuse a service directory, private account, configured RPC, Telegram bot or public liquidity.

| Model constant or result | 1 million | 21 million | 100 million |
| --- | ---: | ---: | ---: |
| Scale K | 1 | 21 | 100 |
| Initial LEAF, all in the pool | 10,000 | 210,000 | 1,000,000 |
| First reward on 10 TEST GNOT | 0.00125 | 0.02625 | 0.125 |
| One forum thank-you in LEAF | 0.001 | 0.021 | 0.1 |
| First full interval budget in LEAF | 495,000 | 10,395,000 | 49,500,000 |
| Intervals until the last whole micro-unit | 40 | 45 | 47 |

All start with 10,000 TEST GNOT. The first example earns 0.000000125% of the cap and pays for 1.25 thank-yous at each scale, before rounding down to whole actions. If the price is instead held at 0.1 LEAF across scales, the first example needs 80, 4 or 1 equal fills respectively, using rewards alone under unchanged eligibility. This alternative price is an offline scenario. The token cap alone says nothing about an exchange value.

## Flow of a successful fill

[The Gno pool](../rewards/pool.gno) enforces direct user calls on chain ID `dev`. Coins have six decimals. The v2 denomination is `/gno.land/r/demo/portleaf/rewards:uleaf`. V1 uses [a separate asset and history](LEAF.md). Their balances never merge. A v2 transaction is one atomic call with exactly the reviewed input, receipt sequence, output, reward and any order conditions.

1. An ordinary swap pays 5 basis points, a limit fill 10 and a quick buy 15. The app fee is taken on the TEST GNOT input for a buy, or gross TEST GNOT output for a sale. The pool separately uses `floor(997 × input × reserveOut / (1000 × reserveIn + 997 × input))` for exchanges. Inputs are capped at 100 TEST GNOT or 10,000 × K LEAF. The gross GNOT leg must be at least 0.01.
2. Of cumulative app fees F, the pool receives the increase in `floor(3F/5)` directly as locked TEST GNOT. There are no transferable LP shares. The buyback allocation is `floor(F/5)`. The remainder stays locked in the vault. There is no operator withdrawal method. Integer remainders carry across transactions.
3. When the unspent allocation reaches 0.01 TEST GNOT or ten successful fills have passed since the last burn, it buys LEAF at post-trade reserves after the LP contribution. If at least one micro-unit is purchasable, the pool burns the purchased amount with `RemoveCoin`. With no fills, no batch settles. A buyback earns no credit.
4. The trader receives the change in cumulative gross issuance via `IssueCoin` in addition to the quoted swap output. A burn permanently reduces outstanding supply and never reopens the issuance budget. Receipts distinguish every component. The model has no team grant or airdrop.

For a first 10 TEST GNOT ordinary buy, app fees are 0.005 TEST GNOT. The pool gets 0.003, the pending buyback gets 0.001 and the locked operating balance gets 0.001. The fixed development network fee is 0.018 TEST GNOT per swap. Up to 0.4 TEST GNOT more must be available for the storage deposit. A deposit is separate from app revenue and network fees.

## Issuance curve and limitations

[The curve](../rewards/curve.gno) and the [independent quote implementation](../rewards_rules.py) use integer millionths. For each fill, G is the gross TEST GNOT leg and L is the LEAF leg before additional issuance. Only successful fills add the following credit to C.

```text
credit = min(floor(G / 2000), floor(L / (1000 K)))
W = 1,980,000,000,000 micro TEST GNOT
cap = 1,000,000,000,000 K micro LEAF
seed = cap / 100
left = (cap - seed) >> floor(C / W)
I(C) = cap - left + floor((C mod W) × (left - floor(left / 2)) / W)
reward = I(C + credit) - I(C)
outstanding = I(C) - cumulative burns
```

The common 0.05% component limits eligibility even on higher-fee modes. The second bound limits first-interval issuance to about 0.025% of the LEAF leg, subject to cumulative integer rounding. There is no bonus per address, click or order. The first two completed intervals reach 50.5% and 75.25% gross issuance including the seed. The first interval requires at least 3.96 billion gross TEST GNOT, assuming every base fee qualifies. This is a mathematical lower bound, with no guarantee the pool can reach it. No activity means no progress. The model uses eligible fees. For comparison, see [Bitcoin's block-height schedule](https://github.com/bitcoin/bitcoin/blob/master/src/validation.cpp#L1671-L1681).

A fourth test-only fixture shrinks both W and the unissued budget by 100,000,000. It crosses a boundary within a fill and reaches its shortened cap on receipt 7. Receipts 8 and 9 continue burning with zero new issuance. This test exercises the arithmetic and the native bank at the cap. No normal supply candidate reached a real first halving during these short tests.

The [flow model](../tools/flow_lab.py) repeatedly buys with 100 TEST GNOT and immediately sells every available LEAF, including rewards. Each cap gets 100,000 synthetic fills. It assumes enough test funds, with no third-party flow, external price, network fee or storage charge. At about 9.97 million gross TEST GNOT per cap the first interval is only about 0.20% complete. As LEAF becomes more expensive in this closed pool the second bound reduces the next reward, even before any halving. The exercise is a sensitivity check. It cannot establish viable volume, future prices, resistance to coordinated trading or one-person fairness. Anyone using more volume can earn more. Closed-pool price drift, concentrated holdings, the fixed storage overhead of a tip and growth of the append-only ledger still matter.

## Wallet and forum

The two isolated forum identities share a `leafjournal` session with v2. A direct thank-you validates the compact post ID, byte length, SHA-256 body digest and author against the [forum](../rewards/forum.gno). It transfers a fixed 0.001 × K LEAF to that author, once per sending address per post. Self-tips fail. There is no app fee, issuance or buyback for a tip. The dev network fee in micro TEST GNOT is `16,000 + 12 × body bytes`. The deposit depends on ledger state. V1 uses its own `leafpool` cookie. Plain reads never create a wallet.

Conditional orders are a visible-tab exercise. The browser watches a user-approved minimum and expiry for up to five minutes. A quick buy also requires a subsequent fill. The Gno contract checks the submitted bounds, amount and exact quote. No worker runs after the page closes. No key is handed to a trading bot. Arming, waiting and canceling an unfilled order have no app fee. No ambiguous write is repeated automatically. A failed submitted transaction can have a network cost. Check receipts before attempting another order.

## Independent checks

```sh
(cd rewards && gno fmt -diff . && gno lint . && gno test -v .)
python3 -B -m unittest discover -s tests -p test_rewards.py
node --test tests/rewards.mjs
python3 -B tools/check_rewards.py --guards
python3 -B tools/check_rewards.py --browser
python3 -B tools/check_rewards.py --boundary
python3 -B tools/check_rewards.py --fresh
python3 -B tools/check_journal.py
python3 -B rewards_audit.py downloaded-v2-receipt.json
```

For disk tests install the additional [persistence binaries](PERSISTENCE.md). All paths are temporary. The boundary run prepares a populated throwaway v1 journal, installs the test-only side pool and checks that the old balances and receipts remain readable. The fresh run uses a temporary v2-only disk journal. Both force a process stop, verify receipts and balances after restart and test cold restoration and another sale. Regular journal tests verify the absence of both pools after normal initialization. These scripts accept no production data directory.

The browser routes are `#leaf`, `#leaf/rewards/ID`, `#leaf/v1`, `#leaf/ID` and `#leaf/compare` for the v2 overview, v2 receipt, legacy pool, legacy receipt and historical v1 cost study respectively. The [offline verifier](../rewards_audit.py) checks transaction bytes, fee distribution, ordered events and accounting. The running node also reads the block, bank and compact author. An exported receipt alone cannot prove chain inclusion or consensus. These are single-validator, resettable test ledgers. There is no public LEAF issuance, conversion or cash value.
