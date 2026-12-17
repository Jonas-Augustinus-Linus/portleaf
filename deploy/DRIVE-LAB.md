# Drive storage lab

Tests run on 2026-12-16 using new loopback Gno ledgers with chain ID `dev`. The reference checkout was `62be1f79`. The service limits and default fee remain unchanged. A read-only snapshot of the public network was used for context. No public network transaction was sent.

## Which path to use

| Use | What a reader can recover | Current limit |
|---|---|---|
| Record → File | One record, including the submitted bytes | 32 KiB |
| Drive | One or more versions, with a digest check on read | 256 KiB per stored version |
| Drive with local encryption | A JWE. The separate JWK is required to recover the original | 191 KiB input, 260,901 B for the largest supported encrypted copy |
| Save a record → File → Fingerprint only | SHA-256 and length only. Keep the original separately | Streamed in 1 MiB steps, checked up to a 1 GiB source |

The filename, transaction arguments and published bytes may be readable by other participants. Cancelling an unfinished draft can release a deposit while the input bytes remain in earlier transactions. An existing published version has no removal operation. A local chain can survive a service restart but cannot guarantee permanent storage. Keep an independent backup and recovery keys separately.

## Results

All amounts are TEST GNOT. The payment for a transaction is the **signed fee**. The difference between the balance decrease and the paid fee is the net storage cost in these trials. Each measured successful upload was reconciled with VM storage events and sender balances. Example costs depend on the owner, file metadata, version and list position.

| Measured in v1.9.0 | Transactions | Fee | Net deposit | Debit |
|---|---:|---:|---:|---:|
| Record, 32 KiB | 1 | 0.018 | 3.4888 | 3.5068 |
| Drive, 16 KiB | 4 | 1.2 | 2.0518 | 3.2518 |
| Drive, 256 KiB | 24 | 7.2 | 27.3989 | 34.5989 |
| Drive, same size with a 25M gas limit in the lab | 24 | 0.6 | 27.3989 | 27.9989 |
| Drive, same size with measured gas replay | 24 | 0.268619 | 27.3989 | 27.667519 |
| 8 MiB with experimental journal segments | 257 | 4.62 | 894.9905 | 899.6105 |
| One byte changed at a fixed offset in that file | 2 | 0.03 | 3.8083 | 3.8383 |
| 1 GiB original fingerprint, second record in a browser session | 1 | 0.012 | 0.2197 | 0.2317 |

A fresh on-disk development wallet after Faucet had 999.6361 TEST GNOT. Saving distinct 256 KiB files in order on two fresh ledgers gave these results. Both runs kept the same admission check. The next upload was rejected without a transaction or a draft. All 63 files and both directories passed a byte check after forced stops.

| Gas per file call | Files | Total bytes | Transactions | Fees | Deposits | Remaining |
|---|---:|---:|---:|---:|---:|---:|
| 300M, service default | 28 | 7,340,032 | 672 | 201.6 | 767.4086 | 30.6275 |
| 25M, experiment only | 35 | 9,175,040 | 840 | 21 | 959.1932 | 19.4429 |

The peak file call consumed 16,883,578 gas in the reduced-limit fill run. Gas limits for other inputs or ledgers can differ. Use a fresh simulation and a safety margin before choosing a live limit. Replaying per-call gas after observing previous transactions is a separate benchmark. The replay uses the first run's measured gas plus 5%, rounded up to the next thousand, then adds 1,000 gas. It can differ by a few micro-units across runs.

## Admission check

For a valid stored byte length `b`, let `p = ceil(b / 12288)`. The dev worker checks the spendable balance against the following budget in micro TEST GNOT under the writer lock.

```text
(p + 2) * 300000                        signed fees for Begin, Append, Publish
+ 2 * 409600 + p * 102400 + b * 100    combined signed deposit ceilings
+ 300000 + 1000                         funds reserved for Cancel
```

At 256 KiB this is 36.7874 TEST GNOT. Unused headroom stays available. There is no extra transfer to reserve funds. The receipt reports amounts only if the balance reads succeed. The old HTTP state without upload terms still renders the payload estimate. The example uses the development realm's prices, [Gno deposits](https://docs.gno.land/resources/storage-deposit/) and [Gno fees](https://docs.gno.land/resources/gas-fees/).

A 16 KiB upload with only 0.7 TEST GNOT exposed a failure in the old adapter. Begin succeeded, the next call and cleanup failed, and the unfinished marker could block a subsequent boot. The new check rejects this upload before Begin. Tests also cover an existing underfunded marker, deferral without borrowing another wallet, and recovery on the original signer. See [persistence](PERSISTENCE.md).

## Run on disposable nodes

Use the tools and matching GNOROOT in the [project setup](../README.md). Disk-backed experiments also need the binaries in [persistence](PERSISTENCE.md). Use an empty path for each run. The scripts create temporary keys. No real wallet, public RPC or active service is needed.

```sh
lab=$(mktemp -d)
python3 -B tools/check_drive_budget.py
python3 -B tools/check_storage.py
python3 -B tools/drive_lab.py "$lab/matrix"
python3 -B tools/drive_series.py "$lab/mixed" --gas 25000000 --mixed
python3 -B tools/drive_series.py "$lab/standard"
python3 -B tools/drive_series.py "$lab/reduced" --gas 25000000
python3 -B tools/drive_segments.py "$lab/small" --kib 256
python3 -B tools/drive_segments.py "$lab/large" --kib 8192
```

Start with `drive_lab.py "$lab/smoke" --quick` for a shorter boundary run. The full series and segment tests take several minutes. `blocks.jsonl` contains signed synthetic transactions and per-call observations. `cases.jsonl` reports integer micro-units and byte lengths. Output may include the repository's sample media. Do not substitute private files.

The segment experiment writes 32 KiB journal records and then an ordered manifest with the total size and digest. The client checks the pinned manifest and the whole result. A partial run can leave paid records without a manifest. Matching chunks are reused for the same account. Identical uploads still require reads. A byte insertion or fresh encryption can change most chunks. The app does not implement this experimental protocol or expose any larger upload limit.
