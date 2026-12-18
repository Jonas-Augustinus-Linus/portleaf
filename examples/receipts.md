# Two sample receipts

[Compare the examples](https://portleaf.pages.dev/check) without a wallet. The page runs the same request and attachment checks as Portleaf’s offline receipt reader. Only the video example requests [Orbit.mp4](Orbit.mp4). It downloads the sample once, verifies its fingerprint, and reuses those bytes. The document example works without that download.

## What happened on the test ledgers

On December 18, 2026 we ran the public preview on two separate, disposable Gno development ledgers. Each test used two fresh test wallets and a 2.50 test GNOT request. The records in [check-data.js](../dashboard/check-data.js) are from those runs. The ledgers have since been closed. Their block numbers apply only to their own runs.

1. **Order 018**. Wallet A saved version 1 for six icons, created a request and updated the same file to version 2 for eight icons. Wallet B then paid the original request. In block 13 the receipt still pointed to version 1. The two files are both 132 bytes. Only the ASCII digit for the quantity differs. The checker hashes the actual UTF-8 bytes of the selected document.
2. **Orbit**. Wallet A recorded a fingerprint, created a request for it and wallet B paid in block 11. The sample video contains 73,037 bytes. The stored attachment is the 134-byte JSON document produced by the v1 marker function. Its digest binds the size and SHA-256 of the video. The video and its original name were omitted from the transaction. Choosing the modified example flips one bit in an in-memory copy and leaves the original alone.

The request covers the recipient, amount, time bounds, document identifier, revision and digest. The local checker recomputes that reference and checks the consistency of the receipt. A matching file alone cannot establish settlement, authorship or the authenticity of a supplied receipt. Use a separately trusted request reference and the correct ledger to verify a real transaction. A fingerprint cannot restore a missing file.

## Reproduce the check

With the local preview running, visit `/check` or run `node tests/check-launch.cjs`. The test checks five languages, keyboard access, small screens, lazy media, failure recovery and late responses. It limits all requests to local static files. The full preview suite also exercises live writes on disposable development ledgers in [documents.cjs](../tests/documents.cjs) and [fingerprint.cjs](../tests/fingerprint.cjs).

To create a single HTML file from the same source, install esbuild 0.28.2 and run the following command from the repository root. The output path must be new. You can set `ESBUILD` to the binary location.

```sh
python3 -B tools/build_check.py Portleaf-Check.html
```

The standalone version includes the sample video and a policy that blocks network connections. Open it locally in a current browser with JavaScript enabled. It has no wallet input, upload form, analytics or remote verification step.
