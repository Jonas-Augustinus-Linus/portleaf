# LEAF v1 buyback comparison on the local Gno dev chain

This historical comparison uses the v1 supply and fee model. See [the separate v2 experiments](REWARDS.md) for the three candidate caps and progressive rewards.

[Open the read-only comparison](http://127.0.0.1:8188/#leaf/compare) · [Pool](../leaf/leaf.gno) · [Experiment](../tools/leaf_batch/leaf.gno) · [Orders](../tools/leaf_batch/orders.csv)

Start the next dev trial at **0.010 TEST GNOT of buyback funds or the tenth successful swap since the last burn, whichever comes first**. This is a choice for this workload. It leaves the installed LEAF realms and their ledgers unchanged. The dashboard opens a small static data file only when the comparison is requested.

## Execution

Each fresh chain starts with 1,000,000 LEAF and 10,000 TEST GNOT in one constant-product pool. Four test wallets submit the same input orders in sequence. The pool applies 0.30% to each exchange including the buyback. The app charges 0.05% once on the GNOT input of a buy or on the gross GNOT output of a sale. In integer millionths, the available budget after a swap is `floor(cumulative_app_fees / 5) - spent`. This carries fractional shares forward. A 0.010 budget corresponds to 0.050 in app fees, or roughly 100 TEST GNOT on that side of the trades before per-order rounding.

A qualifying swap spends the entire available balance at the post-user pool reserves. Native LEAF supply falls by the amount repurchased. No extra transaction, separate keeper, LP token or fiat price is involved. The base case uses the unmodified serving realm. The variant emits `LeafQueued` on accumulation and emits buyback and burn events only when it settles. The rest of the fee vault stays intact. A threshold larger than the available balance leaves a tail in the vault. A count limit is measured in swaps. It cannot clear the tail during inactivity.

## Measured costs

The 130-order stream used 69 buys and 61 sells. All amounts below are in TEST GNOT except counts, gas units and LEAF. The two network columns come from **separate runs**. Setup, initial funding, seeding and failed calls are excluded from the table.

| Rule | Burns | Gas used at fixed limit | Fixed fee | Adjusted fee | Storage locked | LEAF burned | Pending | Longest run without burn |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Every swap | 130 | 977,633,644 | 1.950 | 1.300 | 3.3930 | 36.827171 | 0 | 0 |
| 0.010 | 32 | 904,352,242 | 1.950 | 1.202 | 3.3267 | 36.788424 | 0 | 6 |
| 0.010 or 10 swaps | 32 | 905,351,912 | 1.950 | 1.202 | 3.3272 | 36.788424 | 0 | 6 |
| 0.025 | 14 | 886,567,388 | 1.950 | 1.184 | 3.3060 | 36.784303 | 0 | 12 |
| 0.050 | 7 | 879,077,888 | 1.950 | 1.177 | 3.2896 | 35.711380 | 0.011195 | 20 |
| 0.100 | 3 | 874,565,883 | 1.950 | 1.173 | 3.2705 | 29.058275 | 0.081006 | 37 |

The current signer pays 0.015 per swap at a 15 million gas limit. Lower gas use alone saved **zero** network fees. The second run signed a 9 million limit when accruing and a 10 million limit when burning, paying 0.009 and 0.010 respectively. The measured peak gas use across both schedules was 6,901,950 on accrual and 7,957,876 on settlement. Different workloads or node versions can exceed these measurements. Failed calls can cost gas.

With adjusted limits, 98 accrual-only swaps saved 0.098 over the adjusted immediate baseline, or 7.54%. Lowering the immediate limit alone explains the separate 0.650 difference from 1.950 to 1.300. The signer pays network fees and locks the storage deposit separately. The 0.0658 reduction in locked funds is neither a fee rebate nor additional buyback funding. Both immediate and recommended runs collected 1.932137 in app fees and spent 0.386427 on LEAF. The different timing burned 0.038747 less LEAF.

Increasing the amount to 0.025 with no count limit saved another 0.018 but doubled the longest run without a burn. Other sequences illustrate timing risk.

| 100 equal buys | Every swap | 0.010 only | 0.010 or ten swaps |
| --- | ---: | ---: | ---: |
| 10 TEST GNOT | 100 burns | 10 | 10 |
| 1 TEST GNOT | 100 burns | 1 | 10 |
| 0.01 TEST GNOT | 100 burns | 0 | 10 |

The smallest orders only accumulated 0.000100 in total. The count rule cleared that amount in ten purchases. On a rising one-way path of 100 buys of 10 TEST GNOT, a single purchase at 0.100 burned 8.242698 LEAF versus 8.979288 at 0.010. Settlement count, price drift, unpaid tails and signed fees should be evaluated together. This experiment does not measure public-chain costs, concurrent ordering, liquidity shocks or resistance to price manipulation.

## Reproduce and audit

Use the [pinned local tools](../README.md) and Python 3.11 or newer from the repository root. The comparison accepts no external node address. Every execution creates a fresh loopback dev chain. Supply a new output path for each run.

```sh
python3 -B tools/compare_leaf.py /tmp/leaf-now --profile mixed --target 0
python3 -B tools/compare_leaf.py /tmp/leaf-batch --profile mixed --target 10000 --limit 10
python3 -B tools/compare_leaf.py /tmp/leaf-adjusted --profile mixed --target 10000 --limit 10 --sized
python3 -B tools/leaf_study.py --run --jobs 3 /tmp/leaf-all /tmp/study.json
python3 -B tools/leaf_study.py /tmp/leaf-all /tmp/rechecked.json
cmp /tmp/study.json /tmp/rechecked.json
python3 -B -m unittest discover -s tests -p test_leaf_batch.py
```

The full matrix contains 33 scenarios under each fee schedule and 7,380 signed swaps. The measurement tool checks the actual bank balances, delivered events, gas and storage deposits at each step. The offline replay checks raw transaction hashes and call contents, recomputes the pool, matches bank and burn events and checks conservation of both assets. A run directory contains `blocks.jsonl`, `transactions.csv` and `summary.json`. Run the verifier against the same captured directories for a byte-identical report. Fresh runs generate new signers, timestamps and hashes and can have slight gas differences. The captured execution results are local observations without independent consensus proofs.

For a hard stop, cold-copy restore and stale-quote test, also build the local `portleaf-node` from the pinned node sources as described in the [deployment guide](README.md). Run `python3 -B tools/check_batch_recovery.py`. That test creates and interrupts only a temporary disk-backed chain. It checks that 0.009 pending survives, that stale calls do not settle and that the next valid swap settles exactly once. No step upgrades a persistent service or submits to a public network.
