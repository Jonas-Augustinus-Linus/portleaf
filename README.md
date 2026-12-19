# Portleaf

**Which version of a file did someone pay for?** A payment hash tells you that money moved. Portleaf connects that payment to a particular document, even after the document changes. A client can check the file before paying and use the same receipt to check it again later.

[Try two sample receipts](https://portleaf.pages.dev/check) · [Start without a wallet](https://portleaf.pages.dev/start) · [Open the Onyx testnet realm](https://onyx.testnets.gno.land/r/g1spg9r5dhlk0j7lzd8vr523uvd80ptxrqdt7gtr/portleaf/v1) · [Watch the 75-second demo](https://portleaf.pages.dev/demo) · [Try a payment](https://portleaf.pages.dev/?lang=en&lite=1#native) · [Read live markets](https://portleaf.pages.dev/markets?lang=en) · [Run locally](#try-it-locally)

The [Gnome Tavern entry](https://dorahacks.io/build/55100) uses the [native Gno code](native/) published on **Onyx**. Anyone can read it through Gnoweb. Writes require a testnet wallet and test GNOT. The browser walkthrough below uses two practice wallets on a separate development chain. Its files and payments stay on that chain.

## Explore without connecting a wallet

The [public dashboard](https://portleaf.pages.dev/) reads Gno.land and Onyx. Start with [the short guide](https://portleaf.pages.dev/start) or [use less data](https://portleaf.pages.dev/?lite=1#home). The guide works with JavaScript disabled and links to the two Onyx deployment receipts. English is the fallback. A language in the URL takes priority over a saved choice, then the browser preference. Korean, German, French and Spanish are available.

| Goal | How to try it |
| --- | --- |
| Match a payment to a file | [Check the sample receipt](https://portleaf.pages.dev/check). Switch between the original and revised order, then try a [video fingerprint](examples/receipts.md). The examples use disposable development records and require no signing. |
| Find a tool, address or transaction | Choose Search or press Ctrl/⌘ + K. Try a saved label or paste a public address or transaction ID. Use the arrow keys to move through results. A one-time balance lookup leaves your current wallet unchanged. |
| Open a market | In Search, choose **DEX pools** and try `GNS / WUGNOT 0.3%`. Portleaf fetches a public pool list for the selected network and filters it locally. Compare the full token paths and fee tier before choosing. A 16-character pool ID also opens the pool from the default search. |
| Follow an address | Open [Wallet](https://portleaf.pages.dev/#wallet). Save up to 12 public addresses per network with optional labels on this browser. Other people using this browser profile can see them. Stop watching to clear the active selection or remove an entry to delete it. |
| Check a price | Open [Prices](https://portleaf.pages.dev/#prices) and select a currency. Convert between GNOT, µGNOT and 15 currencies. Stale or missing fiat prices disable fiat conversion. The exact GNOT and µGNOT calculation still works. Request a fresh WUGNOT → GNS quote for the same number of units without wrapping or spending GNOT. |
| Check a trade | Open [DEX](https://portleaf.pages.dev/#dex) and compare up to four pools. Check the fee tier, measured activity, minimum output, source block and expiry. Dashboard quotes are read-only. Eligible routes open a separate [mainnet swap page](https://portleaf.pages.dev/trade) for a new quote and approval in Adena. [Practice](https://portleaf.pages.dev/#lab) uses different assets on a development chain. |
| Find a file or post | Filter the current [Drive](https://portleaf.pages.dev/#drive) page by name, owner, ID or digest, or open an older item using its full ID. Return from payment review to the same list in this tab. Open the proof of a [forum](https://portleaf.pages.dev/#forum) post and go back to the original reply. |
| Review activity | Filter receipts before exporting. [Network](https://portleaf.pages.dev/#chain) shows observed activity. Copy a transaction ID directly or open a receipt, check a participant’s balance and return to the same filtered list. [News](https://portleaf.pages.dev/#news) distinguishes current service status from dated notices. |

The hosted practice chain can be reset. Anyone can read unencrypted content and metadata. Use sample data, keep original files and store recovery material separately. For an existing v1-only development pool, an operator can place an empty `LEAF_V1` marker in the dashboard release root before starting that gateway. This selects the existing pool UI and disables v2 requests. It does not change any ledger, deploy code or set a new supply.

## Mainnet swap with your own wallet

[Get a live quote](https://portleaf.pages.dev/trade) with no wallet connected. This separate page uses the existing GnoSwap router on **gnoland-1**. It supports ten direct pools, GNOT wrapping and unwrapping. Only connect Adena if you intend to use real assets. Check the network, token paths, minimum received, gas and storage deposit before signing. Portleaf adds no swap fee. Read the [limits, risks and verification steps](docs/mainnet-swap.md) before using it.

## Try it in a minute

1. Download the [sample video](https://portleaf.pages.dev/Orbit.mp4) or use [the copy in this repository](examples/Orbit.mp4). In **Payment requests**, choose **Create two test wallets**. The demo runs on a separate Gno development chain and needs no extension.
2. With wallet A, choose **Record a file fingerprint** and select the video. **Save fingerprint only** records a 134-byte description of this sample. The video and its original filename stay on your device. Keep your copy.
3. Enter **2.50** test GNOT, review the request and create it. Use **Check document** to compare the video. A change to a single byte produces a mismatch, even when the filename stays the same.
4. Switch to wallet B and choose **Pay with test GNOT**. Open **Gnoweb** on the receipt and compare the amount, document revision and block. Download **JSON** to check it again under **Wallet → Find receipt**.

Use sample data only. Test history is shared and can be reset. A hash can reveal that someone has a copy of a known file. It cannot restore a file or prove its authorship.

## What runs on Gno

The [native realm](docs/realm.md) owns the file history, request state and payment checks. The reference binds the chain, realm, request ID, recipient, amount, timestamps and pinned document revision with its digest. The realm checks the exact funds and forwards them to the recipient once. Its own `Render` function produces a readable receipt and machine-readable views without a separate database.

The [dashboard](https://portleaf.pages.dev/) reads public blocks, GnoSwap pools and transaction receipts. Practice wallets, transfers, forum posts, uploads, swaps and LEAF experiments use isolated development ledgers. The public demo cannot sign for your real wallet. The [standalone market reader](deploy/MARKETS.md) can query public Gno nodes directly.

To compare the code in a public realm with this checkout, follow the [read-only verification instructions](docs/realm.md#match-a-public-package-to-this-checkout).

## Language and data use

On your first visit, the site chooses the first supported browser language in preference order, falling back to English. It also supports Korean, French, German and Spanish. A language you choose in the menu takes priority on future visits. Choose **Browser language** to clear the preference. A supported link setting like `?lang=fr` overrides the language for that visit without changing the saved choice.

The gateway includes one matching dictionary in the first HTML response. Changing the language in the menu can load a different dictionary on demand. Where a browser reports Data Saver or a 3G or slower connection, the dashboard automatically starts in the lightweight view unless you choose otherwise. You can also open [the lightweight DEX](http://127.0.0.1:8188/?lite=1#dex) on any connection.

## Find a feature locally

| Page | What to try |
| --- | --- |
| [Prices](http://127.0.0.1:8188/#prices) | Start in USD, choose one of 15 currencies, see GNOT market cap, compare market history with up to one hour of five-minute WUGNOT/GNS pool averages, or save a dated observation. |
| [DEX](http://127.0.0.1:8188/#dex) | Find active or newly created GnoSwap pools, inspect balances, candles and receipts, then choose Buy or Sell. Compare net returns across up to two direct pools. |
| [Swap](http://127.0.0.1:8188/#swap) | Choose what to pay, reverse the direction, review the estimated and minimum return and practice with test credits. |
| [Transparency](http://127.0.0.1:8188/#leaf) | In the disposable preview, compare issuance scales, try a dev swap and send a forum thank-you. Export each receipt and inspect reserves, earned LEAF and batch burns. |
| [Network](http://127.0.0.1:8188/#chain) | Check the block number, indexing delay, recent blocks and which apps received transactions. **Compare nodes** checks hashes from up to three mainnet nodes at the same height. |
| [News](http://127.0.0.1:8188/#news) | See the status page, releases, commits, network upgrades, blog, GovDAO and channel uploads. Each has its own time and source. |
| [Record](http://127.0.0.1:8188/#record) | Save a small file, compressed photo, note, link, SHA-256 fingerprint or snapshot. Compare an exported proof with the journal. |
| [Send](http://127.0.0.1:8188/#transfer) | Practice a six-decimal USD-test transfer between enrolled dev addresses. These units have no reserve, market value or redemption. Real USDC and USDT transfers are unavailable. |
| [Forum](http://127.0.0.1:8188/#forum) | Open a board, start a topic or reply. Pause while typing to see the simulated gas fee and storage deposit. Review the text, SHA-256 and maximum required balance before confirming. Reply to a specific post by number. A first line such as `>>2` links to post 2 in that topic. Browse [recent conversations](http://127.0.0.1:8188/#forum/recent), follow a topic in this browser and jump to new replies from [Following](http://127.0.0.1:8188/#forum/following). Select a post number and use **Copy link** for its permalink. Save the visible posts on a page for offline reading. [Read without JavaScript](http://127.0.0.1:8188/r/demo/portleaf/journal:en/boards). |
| [About](http://127.0.0.1:8188/#about) | Search the guide or read the [disclaimer](http://127.0.0.1:8188/#about/disclaimer). |

The public demo and the private installation have independent test wallets and storage. The practice dashboard disables extension signing, pairing and Telegram. The dedicated mainnet swap page has its own wallet flow. Everyone who can open a given site can read its shared test history. Keep keys, personal information and real money out of it.

### Use the market on its own

The [market reader](deploy/MARKETS.md) works as one HTML file. Open DEX and choose **Download lightweight market** or build it locally with Python 3.11+ from the repository root.

```sh
python3 -B tools/build_market.py Portleaf-Markets.html
```

Open the file in a current browser. It reads GnoSwap directly from public Gno nodes, supports five languages and can remember a public snapshot. Use `?lite=1` to refresh manually. The file has no wallet or transaction submission code. The dashboard adds trade history, price charts and optional private wallet review. The existing development chains and LEAF experiments remain separate.

### GNOT display currency

A new browser starts in USD in every language. Home, Prices and DEX share the currency selector. The options are USD, EUR, JPY, GBP, KRW, CNY, CHF, CAD, AUD, HKD, SGD, INR, BRL, TWD and MXN. A manual choice also sets the unit for subsequent chart requests, price exports and forum estimates. It remains in browser storage where available. An existing alert keeps its own saved unit.

GNOT price, change and market cap use a single [CoinGecko observation](https://docs.coingecko.com/reference/simple-price) per refresh. [Chart requests](https://docs.coingecko.com/reference/coins-id-market-chart) use the selected unit. A missing price stays unavailable. A GnoSwap token value marked ≈ is a display estimate using the ratio of GNOT market caps in the selected unit and USD from the same observation. Native pool rates, trade inputs, gas and dev balances keep their own units.

### Compare LEAF designs locally

**The supply cap is undecided.** The [comparison lab](deploy/REWARDS.md) uses disposable development chains, separate from the installed pools. A new disk-backed journal creates no pool. Starting a worker, reading an estimate or moving the comparison controls cannot choose a cap for a site.

In the local preview, open [Transparency](http://127.0.0.1:8188/#leaf) or [the seed receipt](http://127.0.0.1:8188/#leaf/rewards/0). The 1 million reference fixture starts at 1% issued. Use the forum test identities to swap, see rewards and give an author a thank-you. A single-use conditional order runs only while this tab is visible. No external bot, extension signing or real liquidity is involved.

The [original v1 pool](deploy/LEAF.md), where present, uses its own wallet and denomination. Its [receipts](http://127.0.0.1:8188/#leaf/0) and [buyback cost comparison](http://127.0.0.1:8188/#leaf/compare) cover the prior design. [Those 66 runs](deploy/LEAF-STUDY.md) predate the issuance experiment. No v1 balance becomes a v2 balance.

## Keep private test data across restarts

The [systemd installation](deploy/README.md) runs three independent disk-backed Gno development ledgers. The Drive ledger stores file versions, ownership, practice balances and swaps. The payment ledger stores wallet pairs, documents, payment requests and their proofs. The journal stores personal records and USD-test transfers. Its [compact forum](forum/) stores each new post once and reconstructs lists from the same ledger. Each has its own encrypted test keyring, validator and databases. The dashboard keeps alert settings separately.

Use the same browser profile. The private gateway uses HTTP-only cookies to reopen test wallets for up to 90 days of inactivity. Losing the cookie ends access from that profile. A restart does not change the original wallet, file ID or receipt. Testers with access to a ledger can read its shared content. Keep real funds and sensitive data out of these ledgers. Keep any client-side file decryption keys separately.

See the [recovery runbook](deploy/PERSISTENCE.md) for migration, backups, crash checks and the limits of same-host storage. The [journal guide](deploy/JOURNAL.md) covers adding the service to an existing installation, posting limits, proof checks and isolation of a public demo.

## Try it locally

Use Python 3.11+, the [Gno v1.8.1 source tree](https://github.com/gnolang/gno/tree/v1.8.1) and compatible `gno`, `gnokey` and `gnodev` binaries on PATH. The tested gnodev build is [296f29ac3a70](https://github.com/gnolang/gno/tree/296f29ac3a70/contribs/gnodev). The v1.9.0 tools and matching source tree also pass the core and recovery checks. The application uses the Python standard library. Use a recent Node release with the built-in File and Web Crypto APIs for development tests. The team preview was tested on Linux with Python 3.14 and Node 26.

The three Gno tools used for the disposable preview were built from commit `296f29ac3a70e2110bdc84c0975aa43625b31132` with Go 1.25.9. `go version -m "$(command -v gnodev)"` shows the build revision. The three module paths are `github.com/gnolang/gno/gnovm/cmd/gno`, `github.com/gnolang/gno/gno.land/cmd/gnokey` and `github.com/gnolang/gno/contribs/gnodev`.

```sh
export GNOROOT=/absolute/path/to/gno
python3 -B tools/local_dev.py --smoke
python3 -B tools/local_dev.py
```

Open [the dashboard](http://127.0.0.1:8188/). The local launcher uses loopback ports 8186, 8188, 8189, 8190 and 8193. The smoke check uses spare ports. Both create new disposable development chains and temporary wallets. They never load the Telegram credential. Stopping the launcher resets all three ledgers. Use `--demo` to run with the public demo restrictions on loopback. Internet connectivity is needed for public data.

1. Open [Payment requests](http://127.0.0.1:8188/?lang=en#native). Start the two disposable wallets. With A, add a note, enter 1.200345 and review a request. Copy the link and check the amount and attachment.
2. Switch to B. Verify the attachment and pay with test GNOT. Download the JSON receipt. Open the Gnoweb page to read the state rendered by the Gno realm without JavaScript.
3. In [Wallet](http://127.0.0.1:8188/#wallet), choose **Find receipt** and select the saved file. Checking sends the network and a public transaction hash or local test record number. Comparison uses the exact exported file on the device. A matching receipt can describe a failed transaction. Check the outcome separately.
4. In [Drive](http://127.0.0.1:8188/#drive), add a small test file or note. Open the verified version and choose **Attach to payment request**. Review and save the copy to the payment ledger. Replacing the Drive version does not replace the attached copy.
5. To keep a large file local, use **Record a file fingerprint** on the request form. The original filename and bytes stay on the device. The development ledger stores a small text record with a format tag, size and SHA-256. Keep the original. A digest cannot restore a file, guarantee authorship, or keep a predictable file secret.
6. Try [practice swaps](http://127.0.0.1:8188/#lab) with PORT and TIDE, switch networks on the dashboard or open [the lightweight view](http://127.0.0.1:8188/?lite=1). The dashboard supports watch-only addresses without an extension.

### Decide what belongs on the development ledger

Use **Save a record** for a single public file up to 32 KiB, **Drive** for versions up to 256 KiB, or **Save a record → File → Fingerprint only** to compare a large original kept elsewhere. A fingerprint cannot recover an original. Encrypt sensitive data locally before uploading. A cancelled upload may leave readable bytes in transaction history.

The local Drive review shows the signed network fees, an admission balance that includes room for cancellation, and the available test balance when readable. A completed upload reports the actual change in that balance when both reads succeed. See the [capacity measurements and disposable experiments](deploy/DRIVE-LAB.md).

### Keep a Drive file across a development reset

1. Open a checked Drive file. Choose the version you want and select **Back up file**. By default only that version is selected. **Include earlier versions** adds up to 19 preceding revisions. Review every listed name, including any older plaintext. To save an older range, start at its last version.
2. Choose **Check files and create ZIP** and then **Download ZIP**. Keep the ZIP private and save the displayed ZIP SHA-256 separately. A standard unzip tool can read the numbered files and `manifest.json`. Keep the original ZIP unchanged for Portleaf. Keep each encrypted version’s original .jwk key separately.
3. After a reset, choose **Open Drive backup** in Drive. Select the original ZIP. The browser checks every entry and hash locally before offering a download. Compare the ZIP digest in **Details** with your separate copy. This checks consistency only. Someone able to replace a whole archive could also change its manifest.
4. Select a version and choose **Download** to keep it locally. To add that version to a running development chain, choose **Review new copy**, open a demo wallet if needed, then confirm the upload. This creates a fresh ID and version 1, leaving existing files alone. An encrypted version stays encrypted and needs its own original key. No wallet keys, old IDs, links, invoices or balances are restored.

For a **fully disconnected device**, keep [Portleaf-drive.html](offline/Portleaf-drive.html) from a trusted source copy before you go offline. Open it as a local file in a modern browser. Choose a Drive ZIP and paste its separate SHA-256 if available. A mismatch hides extraction and decryption. Choose a version, then download the bytes or open a checked encrypted version with its own .jwk. Clear the form when finished. This reader makes no network requests and never writes to the ledger.

Keep a separate [paid request archive](#check-a-test-receipt-without-network-access) for any related payments. The two ZIP formats have different purposes. The web version can also check a Drive ZIP offline after you open the backup controls. Saving a new copy requires the development server.

### Save a wallet statement

Open Wallet, choose a network and watch a public address. Each page lists up to 20 indexed transactions in a window of at most 30,000 blocks. Use **Older** to fetch another page. **Combine pages opened here** reuses records already in this view. Choose an application and transaction type to narrow the totals and both downloads. The HTML contains the address, block range, matching rows and links to this private dashboard. It has no scripts or external assets. You can open it offline or print it. Keep both exports private.

Select **Check storage** to look up as many as 20 selected public hashes per click. This does not sign or send a transaction. Each row must match the indexed record and checked block result. If verification stops, try again for the remaining rows. The total appears only after every selected row has a result. In the CSV, blank storage cells are unknown and a zero means no corresponding value was reported. The HTML includes storage amounts after a complete check. Discard the view to clear the in-memory lookup results.

Storage locks and releases are gross [native storage events](https://docs.gno.land/resources/storage-deposit/) across an entire transaction. The amount withheld is part of the released amount and must not be added a second time. A transaction can involve more than one address. Never infer a personal balance change from these totals alone. Portleaf v3 receipts include the deposit figures. Older v1 and v2 downloads can still be compared on the fields those formats contain.

The displayed fee sum covers all selected transactions, including failed transactions and ones paid for by someone else. The transfer totals count successful direct GNOT sends without self-transfers, deposits or fees. The CSV uses integer µGNOT. A bounded optional index request reads timestamps for the wallet page. The UI uses device time and the CSV and HTML use UTC. Missing or inconsistent headers leave times blank. If the index trails the node at lookup, the history and HTML show the gap. An indexed statement cannot establish finality. Open an individual transaction online for the node comparison.

### Print a test payment or a public transaction

Open a paid request or a transaction checked against a public block. Select **Print / PDF** and review the addresses and hashes. Use the system print dialog to save a local PDF. Disable browser headers and footers to omit the site URL. The preview uses the checked record already in memory and loads its own script and stylesheet only when selected.

Test receipts identify the development chain, revision and request reference. Public records distinguish execution status from block inclusion and show a supported swap's actual event amounts when available. The timestamp is in UTC. Keep the original machine-readable export for comparison. A printout cannot prove the identity of an address holder.

### Check a test receipt without network access

On a paid request choose **Save offline copy**. Review the file list and select **Download ZIP**. The browser rechecks the attachment version, owner, length and SHA-256 digest. It includes the checked receipt as `receipt.json`, a copy of the offline tool verified against the build digest, localized instructions and the exact attachment when present. The ZIP contains wallet addresses and is unencrypted. Keep the original request reference in a separate trusted place.

- An ordinary attachment has a fixed name with a text, image or video extension. Other types use `attachment.bin`. Compare the bytes against an independent copy before opening files.
- An encrypted attachment is saved as `attachment.jwe`. The .jwk recovery key and original plaintext stay out of the ZIP. Keep the key separately and use a trusted copy of the tool.
- A fingerprint-only request saves the small `fingerprint.txt` marker. Select the separately retained large original for comparison.
- The exported files can be checked after a reset. They cannot restore a ledger, balances or a payment history.

For the tool alone, download [Portleaf-offline.html](dashboard/Portleaf-offline.html) from **Wallet → Find receipt** while connected. Keep the exact exported JSON, the original file and a link or request reference received independently. Open the HTML directly in a modern browser and choose the saved JSON. Enter the independent reference and select the original file if available. Clear the form after use.

The checker compares the request fields with their SHA-256 reference. It tests the original against the digest of the attached bytes or a Portleaf fingerprint record, using 1 MiB chunks locally. Matching data cannot authenticate the issuer, verify a payment or establish block inclusion. A modified receipt with a newly generated reference can pass its own internal check. Use a separately trusted reference and compare the receipt with the running ledger before relying on the outcome. The offline tool accepts only payment request receipts from the Portleaf development realm. Public transaction receipts and practice swaps use the online comparison.

### Keep a test file encrypted

The Drive upload review and the payment document form offer optional **Encrypt on this device** for files up to 191 KiB. Download the generated .jwk file, select it again and wait for the recovery check. Only the explicit third step stores the encrypted .jwe copy. Keep both files before stopping a development ledger. For a receipt comparison, select the .jwe bytes. To open the original, load the .jwe copy and its .jwk file in the standalone HTML, or choose the key while viewing the encrypted attachment.

Each version uses a new 256-bit key and a 96-bit random IV through Web Crypto. The payload is the original byte string in [compact JWE](https://www.rfc-editor.org/rfc/rfc7516#section-3.1) with [direct encryption and A256GCM](https://www.rfc-editor.org/rfc/rfc7518#section-5.3), a 128-bit tag and authenticated header. The exported [octet JWK](https://www.rfc-editor.org/rfc/rfc7517) contains the secret and original filename as a local extension. Keep the exact downloaded file for the built-in checker. The filename is a display hint supplied by the key file, outside the encrypted data. Unrecognized filename extensions download as .bin. No decrypted content is executed or rendered by the application.

The key file is unencrypted. Anyone who obtains the key file and encrypted copy can read the document. The app has no key escrow, recovery or rotation service. The device, browser and code served to it must be trusted. Size, timing, account, history and previously unencrypted revisions remain visible. Encrypting an attachment does not hide the invoice, receipt, address or amount. Keep using disposable sample data. This is a development preview without independent cryptographic review.

## Boundaries

| Component | Scope |
| --- | --- |
| [Gateway](gateway.py) | Loopback-only HTTP server with fixed paths, same-origin writes and an explicit list of upstream services. Expose only this port through authenticated private HTTPS. |
| [Gno reads](hub/chain.py) | Public mainnet and Onyx RPC and indexer data. The chain chart groups either 240 or 1,440 blocks into 24 ranges. One primary action is assigned per transaction. Direct activity covers recognized messages only. Each history page scans up to 30,000 blocks and shows up to 20 records. |
| [Receipt checks](dashboard/verify.js) | Recompute the SHA-256 of raw transaction bytes from the node at the indexed height and position. Also compare execution success and gas used. Known GnoSwap event fields yield actual fills. Other fields including addresses, amount summaries and requested fees depend on the indexer. This is not a light client or independent consensus verification. |
| [Wallet](dashboard/connect.js) | An explicitly connected Adena extension can request a real send, conversion or swap. Wallet actions can cost funds. Do not sign on a public network for this demo. The automated tests simulate declined prompts. No public transaction or public Portleaf deployment is needed. |
| [Swap](dashboard/market.js) | The shortcut uses the 0.30% WUGNOT/GNS pool. [DEX orders](dashboard/pool-order.js) use the selected direct pool and exact-amount approval for supported input tokens. The default tolerance is 0.5%. Options are 0.1%, 0.5% and 1%. The minimum is rounded up in base units. Quotes expire after 45 seconds. Check the exact contract, sender, output and network before any independent use. |
| [Prices](hub/markets.py) | GnoSwap pool reads and oracle observations plus a separate CoinGecko market reference for the gno-land asset. The hub shares provider cooldowns across chart currencies and spot prices. A visible chart shows the next retry time and resumes automatically. GnoSwap observations stay independent. Fiat references never enter the signing path. |
| [Pool activity](hub/dex.py) | The [on-chain directory](hub/listings.py) includes pools with no recent fills. Validated CreatePool events mark new pools. Each successful Swap leg counts separately. The DEX receipt can reconcile router totals across legs. Balances show token holdings. Partial intervals and skipped events are labelled. |
| [Valuations](hub/dex.py) | On mainnet, GNOT uses CoinGecko’s circulating market cap. Supported pool tokens use [GnoSwap](https://gnoswap.io/api/v1/tokens/prices) values matched by exact token path. The table labels the supply basis. Issued value can include locked tokens. Wrapped value covers the wrapper only. Each row refers to one token, so several pools can repeat a value. Avoid adding the rows together. Missing data stays unavailable. The server reuses GnoSwap reads for 90 seconds and CoinGecko reads for 180 seconds. The GnoSwap timestamp is the fetch time. |
| [Live blocks](hub/live.py) | A visible page polls the head roughly every 3.5 seconds. Cached data and late blocks are labelled. The activity window rechecks the join when it advances. |
| [Compare nodes](hub/nodes.py) | On demand the hub reads only public block metadata from [Gno.land](https://docs.gno.land/resources/rpc-endpoints/), [Nodely](https://nodely.io/docs/gno) and [NodesHub](https://services.nodeshub.net/mainnet/gnoland). It compares hashes at the lowest eligible height and excludes nodes still syncing. The result is cached for ten seconds. While the report is visible it refreshes about every 14 seconds. Opening a hash or selecting text holds the comparison. A match can include an old block. The view shows the gap to the highest responsive, synchronized node and flags stale comparisons. This diagnostic never selects a wallet or trade endpoint. |
| [News](hub/updates.py) | Fixed public feeds with independent caches and direct links. A software release can precede a network upgrade. |
| [CCIP](hub/signals.py) | Directory, travel time and message lookup are informational. No bridge transaction is signed. |
| [Journal](journal/) | Records, practice sends and older posts share a ledger with the [append-only forum](forum/). [Fee simulation](forum_meter.py) uses only lengths and public context before confirmation. [Topic and account views](forum_index.py) are rebuilt in memory. [Storage and proof details](deploy/JOURNAL.md). |
| [Gno ↔ Solana](hub/bridge.py) | Read the mainnet GNOT and BUBBLE routes, pause flags, lock and claims at one Gno height. The bridge is in a testing phase. Solana's finalized Token-2022 mint supply is read separately at a recorded slot. Both asset quantities use six decimals. The flags cover Gno sends, return claims and Gno payouts. An unset flag does not guarantee delivery. The app never initiates a bridge transfer. |
| [Drive and swap](realm/) | An isolated Gno realm for versioned files and a two-credit practice pool. New addresses receive 10,000 PORT and TIDE apiece. Files are chunked in 12 KiB parts and capped at 256 KiB. A persistent worker checks the upload journal at startup, cancels matching funded drafts and keeps the last published version. Older unfunded markers are held for the original signer. The local budget uses 100 µGNOT per added byte, metadata caps and a cancellation reserve. |
| [Payment realm](native/) | Separate isolated Gno state at `gno.land/r/demo/portleaf/v1`. A request binds recipient, amount, expiration, file revision and digest. Exact payment is checked and forwarded in a single call. [Gnoweb view](http://127.0.0.1:8188/r/demo/portleaf/v1:en) uses realm Render output and a restrictive HTML reader. |
| [Personal alerts](hub/alerts.py) | Private Telegram pairing, transaction alerts, one GNOT price threshold in a saved currency, opt-in Gno bridge pause changes, optional single-attempt development payment notifications, and manual receipt delivery. See [deployment](deploy/README.md). No arbitrary bot signing or transfers. |

All three development ledgers use `dev` but have different realms, keys and histories. All ledger bytes are visible to other testers with access, including older versions. For encrypted files only the encrypted copy is stored there. A private site does not make on-chain data confidential. Never use real documents, personal identifiers, real credentials or funds as fixtures. The small WebP and MP4 examples are included. Optional local conversion creates a still image or a muted clip of about four seconds. Long videos can be fingerprinted separately.

### When public data stops changing

The live indicator turns amber after 20 seconds without a new block, when the index falls more than three blocks behind or when readings are unavailable. Market pairs, pool balances and exchange rates each display their own time and are flagged after 25 seconds. Pool history has a 150-second threshold and reference currency prices have a 300-second threshold. Saved market snapshots include the delay flags.

When all five recent indexed blocks are newer than the public RPC, the dashboard shows both heights and times. Only the activity chart, application rankings and DEX fills can advance on that separate index. Balance reads, wallet cursors, swap quotes and block receipt checks stay bound to the RPC. Pool snapshots identify the two heights. A sample is rejected if block heights skip, timestamps run backwards or chain identifiers differ.

A delayed public block can still be read. A new swap estimate needs a recent block. On the Swap shortcut, when an estimate expires or its source is unavailable, the same screen can request it again on up to three newer, synchronized blocks. Retries respect the provider’s delay and back off after each attempt. Changing the input or switching pages cancels it. A DEX order requires an explicit quote refresh. The shortcut retry only asks for a price. It never authorizes a transfer or opens a signing prompt. When the public RPC is down, a validated five-block index sample can still power activity and DEX views. RPC height stays blank and the wallet cursor stays paused. The forum and development ledgers can keep working while a public node is behind.

## Verify

From a fresh checkout or an unpacked source ZIP with the Gno tools configured, run the core checks with `python3 -B tools/check_preview.py`. This checks seven Gno packages, including the batch study, and runs Python tests, Node tests and a smoke test using spare ports. For the browser checks, install Chrome and run `npm ci --ignore-scripts` once. Run the separate storage test for changes to the persistent workers, even if the full preview checks pass.

| Command | Additional coverage |
| --- | --- |
| `python3 -B tools/check_drive_budget.py` | Check insufficient balances, deferred cleanup and the exact maximum-file threshold on both file ledgers. Requires the [disk-backed binaries](deploy/PERSISTENCE.md). |
| `python3 -B tools/check_storage.py` | Real disk-backed migration and crash test in temporary directories. Requires the [two additional binaries](deploy/PERSISTENCE.md). |
| `python3 -B tools/compare_caps.py` | Compare three supply caps and an accelerated boundary fixture on four disposable Gno ledgers. |
| `python3 -B tools/check_rewards.py --boundary` | Check a populated v1 test fixture, v2 swaps, a 4 KiB forum tip, restart and cold restore. Use `--browser` separately for the UI. |
| `python3 -B tools/check_journal.py` | Crash, restart and snapshot restoration with real Gno calls, persistent sessions, proof comparisons, replies and a transfer race. |
| `python3 -B tools/check_forum_cost.py --boundary` | Compare estimates, signed test limits, locked amounts and payer balances across 130 disposable posts and replies. Omit the flag for a 10-entry check. |
| `python3 -B tools/check_preview.py --browser` | Both standalone readers and an actual Drive restart with a fresh Gno chain and wallet. |
| `python3 -B tools/check_preview.py --full` | Core and browser checks plus the dashboard, mock Telegram, transfer budget, accessibility and standalone Drive. Requires public read APIs and free local ports 8186, 8188, 8189 and 8190. Starts and closes its own temporary services. |

Use `npm run test:recovery` for the isolated Drive test alone. It uses two disposable servers on spare ports. None of these commands loads a live Telegram bot or requests an actual wallet signature.

### Individual checks

```sh
(cd realm && gno fmt -diff . && gno lint . && gno test -v .)
(cd native && gno fmt -diff . && gno lint . && gno test -v .)
(cd journal && gno fmt -diff . && gno lint . && gno test -v .)
(cd forum && gno fmt -diff . && gno lint . && gno test -v .)
(cd leaf && gno fmt -diff . && gno lint . && gno test -v .)
(cd tools/leaf_batch && gno fmt -diff . && gno lint . && gno test -v .)
(cd rewards && gno fmt -diff . && gno lint . && gno test -v .)
python3 -B -m unittest discover -s tests -v
npm test
```

The browser suite uses Node, Chrome, Playwright and axe-core. Start the local launcher in a separate terminal. Run tests sequentially. The fixture for Telegram routes outgoing calls to a local in-memory inbox. The tests use disposable local wallets. Public activities and prices are live and may temporarily be unavailable.

```sh
npm ci --ignore-scripts
export BROWSER_CHANNEL=chrome
npm run test:ui
npm run test:launch
npm run test:alerts
npm run test:bandwidth
npm run test:accessibility
node tests/load.cjs
node tests/web.cjs
PHOTO=/path/to/test.png VIDEO=/path/to/test.mp4 node tests/media.cjs
```

The last test requires two non-sensitive fixtures larger than 256 KiB. [Media sample checks](tools/samples-check.cjs) optionally use FFmpeg. The browser suite also runs an encrypted file through both ledgers, verifies that the requests omit the key and plaintext, and recovers it in the standalone checker. Node exercises a separate OpenSSL decryption path. No runtime CDN is used. Ubuntu is served with [its license](web/ubuntu-license.txt). The incremental SHA-256 implementation for files over 1 MiB is bundled from [@noble/hashes](https://github.com/paulmillr/noble-hashes) with its MIT notice in [sha256.js](dashboard/sha256.js). See [build notes](deploy/README.md).

### Interpreting bridge readings

On the [Bridge page](http://127.0.0.1:8188/#bridgeView) with mainnet selected the Gno/Solana snapshot and CCIP panels use separate sources. Gno's route code defines expected supply as locked minus owed minus voided plus lost. The Gno reader checks that sent minus paid equals locked, that each route is registered and unmigrated and that the destination program and domain match the published deployment. The Solana reader checks the genesis hash, token owner and mint metadata and reads the finalized slot time. The Gno flags remain available if Solana supply cannot be read. The difference between quantities may reflect pending transfers or the clocks of the two networks. This screen cannot prove a transfer, solvency or route safety. Use the [bridge status page](https://bridge.gno.world/status) for additional context.

## Credits

Portleaf uses the [Gno toolchain](https://github.com/gnolang/gno) and standard library, [GnoSwap](https://gnoswap.io/) public interfaces, the [Ubuntu font subset and licence](web/ubuntu-license.txt), and external data sources listed below. [Playwright](https://playwright.dev/) and [axe-core](https://github.com/dequelabs/axe-core) are development dependencies. The project is independent of these providers.

## Reference interfaces

- Gno [network list](https://docs.gno.land/resources/gnoland-networks/), [RPC](https://docs.gno.land/resources/rpc-endpoints/) and [Gnoweb](https://docs.gno.land/users/explore-with-gnoweb/).
- Adena [transaction requests](https://docs.adena.app/integrations/transactions/sign-and-send-a-transaction.md) and GnoSwap [dry runs](https://docs.gnoswap.io/contracts/router/router_dry.gno) and [exact input](https://docs.gnoswap.io/contracts/router/exact_in.gno).
- GnoSwap [TWAP](https://docs.gnoswap.io/references/twap), [token metadata](https://github.com/onbloc/gno-token-resource), CoinGecko [simple price](https://docs.coingecko.com/reference/simple-price) and [market history](https://docs.coingecko.com/reference/coins-id-market-chart).
- [Gno storage deposits](https://docs.gno.land/resources/storage-deposit/), [Circle listed addresses](https://developers.circle.com/stablecoins/usdc-contract-addresses) and [Tether supported networks](https://tether.to/en/supported-protocols/).
- Chainlink [CCIP directory](https://docs.chain.link/ccip/directory/mainnet).
- Gno [bridge deployment](https://github.com/gnolang/bridges), [GNOT lock](https://gno.land/r/g1zdaz6sypk5tdsjc2fzsqrrn4ttn8qzmnl4waqp/hlgnot) and [BUBBLE lock](https://gno.land/r/g1zdaz6sypk5tdsjc2fzsqrrn4ttn8qzmnl4waqp/hlbubble). Solana [multiple accounts](https://solana.com/docs/rpc/http/getmultipleaccounts) and [block time](https://solana.com/docs/rpc/http/getblocktime).
- Telegram [deep linking](https://core.telegram.org/bots/features#deep-linking) and [Bot API](https://core.telegram.org/bots/api).
