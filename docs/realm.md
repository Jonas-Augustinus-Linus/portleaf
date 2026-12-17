# Portleaf on Gno

A designer can send a payment request for a particular cut of a video. The buyer checks a local copy, pays the request and saves the receipt. The same request still points to that cut if the designer publishes a new revision tomorrow.

[Watch the demo](https://portleaf.pages.dev/demo) · [Open the practice app](https://portleaf.pages.dev/?lang=en&lite=1#native) · [Read the code](../native/) · [Run the walkthrough](../README.md#try-it-in-a-minute)

## Onyx testnet

Open [Portleaf on Gnoweb](https://onyx.testnets.gno.land/r/g1spg9r5dhlk0j7lzd8vr523uvd80ptxrqdt7gtr/portleaf/v1) to read the live realm without a wallet. Check for `onyx-1` and the block number at the top. The [function guide](https://onyx.testnets.gno.land/r/g1spg9r5dhlk0j7lzd8vr523uvd80ptxrqdt7gtr/portleaf/v1:en/functions) lists the inputs for saving a file, requesting payment and settling it. Use only test GNOT and public sample data. The practice app and its video use a separate ledger.

**Realm**  `gno.land/r/g1spg9r5dhlk0j7lzd8vr523uvd80ptxrqdt7gtr/portleaf/v1`

| Event on 17 December 2026 | Block and transaction index | Transaction SHA-256 |
| --- | --- | --- |
| Package added | [1,919,946](https://rpc.onyx.testnets.gno.land/block_results?height=1919946) · 0 | `9FA50ECCAE3D993AF7CEC7B724B47091485180D26FBD36FCF4AF3DD9F421D0B9` |
| Package enabled | [1,919,956](https://rpc.onyx.testnets.gno.land/block_results?height=1919956) · 1 | `211AF9D7C5D4CE1D9E0DF305E4315C96831157357696056A153EC3FB8E3EBFDA` |

The [deployed sources](https://github.com/Jonas-Augustinus-Linus/portleaf/tree/950279cb71bc58257e5abbfcd189d5321a2e1dba/native) comprise four Gno files and a module manifest. The deployment used 0.050001 test GNOT in gas and locked 8.315100 test GNOT in storage. Individual payments have their own fees. Portleaf has no mainnet deployment.

## How to inspect a receipt

Open **Gnoweb** from a paid request. Read the network, realm path, recipient, amount, payer and settlement block. Follow the document link to the exact revision. The invoice stores the digest of the attached bytes. There are two cases.

- **A saved document** has the SHA-256 of its bytes. The owner can publish another version, but a request keeps the selected version and hash.
- **A fingerprint** is a tiny document. Its own SHA-256 is on the invoice. The document holds the byte count and SHA-256 of the original file. Portleaf checks both layers. Copying just the invoice hash into a checksum tool for the video will give the wrong comparison.

The included [sample](../examples/Orbit.mp4) has 73,037 bytes. Compare these two lines with the file and the receipt.


~~~text
Original file    3a059f36b1847fe891bc20fe30fb17d5ba3ab09df29ffa384a952c934aca6871
Attached record  ae03b6b04ab1cf39a21d1be5a470e07ec79fab356c5c0e365411c9f56d8e648e
~~~

The attached record is UTF-8, indented with two spaces and with no trailing newline.

~~~json
{
  "format": "portleaf.sha256.v1",
  "bytes": 73037,
  "sha256": "3a059f36b1847fe891bc20fe30fb17d5ba3ab09df29ffa384a952c934aca6871"
}
~~~

## The contract

| Stage | Code | Invariant |
| --- | --- | --- |
| Save | [storage.gno](../native/storage.gno) | The owner supplies the expected current revision. Chunks arrive in order. A publication must match the announced byte count and full SHA-256. |
| Request | [payments.gno](../native/payments.gno) | Only the owner can attach a published revision. Amounts use integer ugnot. A request lasts 5 minutes to 30 days. |
| Pay | [payments.gno](../native/payments.gno) | A different wallet must send the exact amount, recipient and reference while the request is open. A successful transfer records the payer and height. Expired, withdrawn or settled requests cannot be paid. |
| Read | [render.gno](../native/render.gno) | Gnoweb renders the same state in English, German, French, Korean or Spanish. A read does not need a transaction. |

For small documents, use `Save` or `Note` up to 12 KiB. For a larger public object, call `Begin`, `Append` and `Publish` for up to 256 KiB. Each write can incur a gas fee and storage deposit. The contract has no administrative withdrawal, token rewards, swap pool or dependency on a hosted price source.

## Read-only routes

Append the suffix to the realm in Gnoweb. For the local application use [the development realm](http://127.0.0.1:8188/r/demo/portleaf/v1:en) after starting the [local launcher](../README.md#try-it-locally). Replace each example number with one from the same ledger. For raw data use a node's `vm/qrender` query.

| Suffix | Result |
| --- | --- |
| `:en/request/1` | Request or receipt, with a link to its pinned document |
| `:en/file/ID/1` | A specific publication with owner, size and SHA-256 |
| `:en/wallet/ADDRESS/0` | First page of that wallet's activity |
| `:info` | Chain, height, request count and recent documents |
| `:invoice/1` | Raw invoice state |
| `:manifest/ID/1` | Manifest for a specific revision |
| `:chunk/ID/1/0` | First chunk of that revision, in Base64 |

## Reproduce the tests

Run the following checks from the repository root with a matching Gno source tree and tools on PATH. They use disposable state.

~~~sh
(cd native && gno fmt -diff . && gno lint . && gno test -v .)
python3 -B tools/local_dev.py --smoke
~~~

[Receipt tests](../native/payments_test.gno) cover revision pinning, changed parameters, replay, expiry and cross-chain references. [Storage tests](../native/storage_test.gno) cover ownership, concurrent drafts, bad digests and boundary sizes. [The browser test](../tests/fingerprint.cjs) verifies that the video bytes and name stay local, changes one byte, checks the mismatch and verifies an exported receipt.

## Limits

Transactions are public, including cancelled uploads. A digest can be compared by someone who already has the file. A receipt confirms what the chain recorded. It cannot prove delivery, rights to the work, or agreement on its quality. The contract is experimental and has not had an independent audit. Use test funds for the demonstration.

## Match a public package to this checkout

The local module uses `gno.land/r/demo/portleaf/v1`. The [release tool](../tools/native_release.py) takes a public Gno address and derives `gno.land/r/ADDRESS/portleaf/v1`. It never accesses a keyring, signs a message or broadcasts a transaction. Run the first two lines to check Onyx. The optional export needs a new folder name.

~~~sh
CREATOR=g1spg9r5dhlk0j7lzd8vr523uvd80ptxrqdt7gtr
python3 -B tools/native_release.py "$CREATOR" --check onyx
python3 -B tools/native_release.py "$CREATOR" --export ./portleaf-v1
~~~

The offline export creates a new directory and prints SHA-256 checksums of its five files. Only the module path changes. To test that exact namespace, copy the two native test files into a temporary copy of the exported directory and run `gno test .` inside the copy. Keep tests outside the upload.

A network check verifies the creator, submission height, activation state, file inventory, manifest and all four Gno source files. The tool requests the opening block for every read. Some nodes serve the latest VM state even when asked for a particular block. The check records the block numbers from both rendered views and requires them to fall in order between the opening and closing chain heights. It cannot establish a single historical snapshot.

Exit code 0 reports a source match and a working render over RPC, 1 means absent or pending, and 2 means the result could not be verified. A submitted package can remain pending until a network approver enables it. The check does not assess the availability of a particular web gateway or the trustworthiness of its RPC provider.
