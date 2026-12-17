# Portleaf markets

Open the [DEX](http://127.0.0.1:8188/?lite=1#dex) in a running dashboard, or use one read-only HTML file. The market does not require a new deployed realm, a background indexer, a database of its own, an API key or a new token. A new project can appear when it has a supported GnoSwap pool on the selected chain. Creating a token alone does not establish a trading pair.

## Try a pair

1. Choose the network. Search by token, full package path or pool ID. Use **New pools** for confirmed creations in the displayed interval. Use the holdings view to include pools with no fills. A star saves a local watch.
2. Inspect the input and output paths. The second token is the quote unit. A balance is the amount held by that pool, including liquidity that might be outside the active price range. It cannot tell you what you can sell.
3. Choose **Buy** or **Sell**, enter the amount to pay and request a quote. A comparison can include one other fee tier for the same two paths. Choose it explicitly to request a fresh quote. Compare output after fees, the minimum to receive and the difference from a recent pool price.
4. On the private dashboard, connect Adena only if you want a wallet review. The preview and downloadable market cannot request signatures. Read both messages and the wallet's network charges. An unsigned quote never reserves funds or guarantees inclusion.
5. Open a fill in DEX to compare the transaction result with the pool trade. A route can use several pools. The optional breakdown reconciles all pool movements with router output and any recorded router fee. A mismatch suppresses the breakdown. Its fields stay out of saved v1–v3 receipts. Historical assets with no local precision use raw units and show the token path.

## Two ways to operate

| Capability | Standalone file | Dashboard |
| --- | --- | --- |
| First view | RPC status and a single bounded pool evaluation, plus a registry read if needed | Pool directory first where possible, then a shared indexed window |
| Freshness | Visible tab, every 15 seconds by default. Manual on Data Saver, slow connections or `?lite=1` | Existing visible-tab head check about every 3.5 seconds. Reuse contiguous empty blocks |
| Discovery | A new badge means first seen on this device since a complete previous snapshot | A new badge requires a successful GnoSwap CreatePool event inside the measured period |
| Prices | Native pool prices in the second token | Last fill, pool price, chart and optional reference valuations |
| No network | Last public view if the browser permits local storage. No live estimate | Delayed status. Existing recovery tools and development ledgers have separate availability |
| Execution | Read-only direct estimates | Read-only in preview. Supported directions allow explicit wallet review on private installations |

```mermaid
flowchart LR
  File[Standalone file] -->|GET| RPC[Gno RPC]
  Browser[Dashboard] --> Hub[Portleaf gateway]
  Hub -->|status and VM queries| RPC
  Hub -->|successful events and block times| Index[Gno public index]
  Hub -->|optional display data| Reference[Reference prices]
  Hub --- Cache[Bounded process memory]
  RPC --> Tree[GnoSwap pool tree]
  RPC --> Registry[GRC20 registry]
  RPC --> Router[GnoSwap router]
  Browser -->|private review only| Wallet[Adena]
  Wallet -->|user approved transaction| Chain[Selected Gno network]
```

The [pool directory](https://gno.land/r/gnoswap/pool) and [token registry](https://gno.land/r/nt/grc20reg/v0) provide the identities used for discovery. The listing and filtering concepts are informed by [DEX Screener listings](https://docs.dexscreener.com/token-listing) and [Birdeye new listings](https://docs.birdeye.so/reference/get-defi-v2-tokens-new_listing). Neither service is a runtime dependency. The dashboard fetches optional USD and currency displays separately. A price service outage cannot change the route, the wallet approval or the minimum output.

## Read and storage budgets

- [Discovery](../hub/listings.py) reads up to 64 canonical paths and requests balances and the square root price for the first 16 in the same VM call. On an execution-budget error it can request paths alone. At most six unknown assets go into a registry read. Unknown precision blocks order entry. The dashboard supplements the tree with successful events and flags a bounded directory. Both clients can miss unsupported packages, fee tiers, pools outside the window or paths beyond those bounds.
- The gateway reuses one directory per network for up to 60 seconds when called. Relevant new trades and pool creation can refresh it sooner. A per-network lock coalesces initial reads. No timer runs this work on an idle gateway. A 64-entry cache bounds selected pool snapshots. Neither an address balance nor a user's quote enters this cache. Disk storage for market history is zero.
- [History](../hub/dex.py) starts at most 32,000 blocks back, filters to at most 24 hours, and admits up to four pages of 100 transactions per scan. An incomplete boundary block is re-read in full or excluded with shorter coverage. Count successful Swap events, so a transaction touching two pools contributes to two charts. The graph service supplies these historical events. Without history the live directory can still supply estimates. Missing data stays unknown.
- The [browser](../dashboard/dex.js) downloads fills only for the selected row. Latest headers must cover the full gap before the page advances across empty blocks. A busy block, a gap, a stale timestamp or an expiring event triggers another board check. The detailed pool price has an independent clock. The UI labels block height as the head observed when the request began. An RPC may return query height zero. A requested height is not evidence of a historical execution at that height.
- Public RPC capacity, index quality, CORS, request size and rate limits constrain this approach. The [Gno RPC reference](https://docs.gno.land/resources/rpc-endpoints/) describes the public endpoints. A self-operated archive or paid provider would add operational cost. Consider it only after measuring sustained coverage loss, cold-start failures or provider throttling. Active tabs still use bandwidth. The file sends requested tokens and amounts to the selected public RPC, which can also see the visitor's IP. The gateway proxies dashboard lookups.

## Order boundaries

| Operation | Scope |
| --- | --- |
| `GET /live/dex` | `layout=open` can return early with `loadingTape`. `layout=board` accepts a 16-hex-digit `focus` and a `version`. An unchanged version can omit the pairs. |
| `GET /live/tape` and `/live/pair` | Current fills or a fresh balance and price read by network and published pool ID |
| `POST /live/pool-quote` | Network key, published pool ID, buy or sell and an integer amount string. The hub constructs the route. No address is required. |
| `POST /live/pool-funds` | Private dashboard only. Checks a connected address's spendable input and native GNOT balance. The wallet determines final network costs. |
| `POST /live/record` | Network and transaction hash. An optional `view` of `pool` returns the canonical receipt alongside a display-only route summary. Both use the same block result. |

The [simulation](https://docs.gnoswap.io/contracts/router/router_dry.gno) requests the entire exact input. The browser and gateway use integer token units. Portleaf adds no fee or referral to these public GnoSwap routes. The quote includes the [pool and router charges](https://docs.gnoswap.io/core-concepts/fees). The selected pool's fee comes from its path. The router fee is read in the same evaluation. Gas and possible storage charges are separate. A nominally higher fee can yield more output when the pool price and available liquidity differ.

The dashboard reports a historical range in GNOT for the current network and displayed window. The index response already used for charts includes gas fees, call names, package paths and deposit events. Samples must have two messages, an approval from the input token package followed by an exact-input router call, and one successful pool leg. The range may include other tokens on the same network. Its [gas fee](https://docs.gno.land/resources/gas-fees/) is transaction-wide. The [storage deposit](https://docs.gno.land/resources/storage-deposit/) is the gross amount locked before releases. Missing lock events suppress the storage range. These past values never set the transaction's fee, change the price or predict the net wallet debit.

The [order builder](../dashboard/pool-math.js) checks the chain, full paths, side, amount, implementation and expiry. It compares the selected direct pool and up to one other tier within one VM evaluation. A resource failure can fall back to one pool. Incomplete input, unknown precision or a missing output cannot become an actionable estimate. No promise of the best route across all pools, intermediate tokens or split orders is made.

Only the private dashboard can construct a wallet request. After checking identity and balances the browser prepares exact-amount approval to the fixed router spender and one [exact input call](https://docs.gnoswap.io/contracts/router/exact_in.gno). Supported token packages and the mainnet factory have explicit approval formats. Discovered packages never become arbitrary approval targets. Unreviewed tokens require acknowledgement. A token may be receivable yet have no supported return route, which is shown before review. Discovery and a successful simulation cannot establish token safety, transferability or future liquidity.

Default slippage is 0.5%. The controls also allow 0.1% and 1%. The minimum output rounds up in the smallest token unit. The estimate ages out after 45 seconds. The transaction deadline is 120 seconds from the observed block time. Expiry removes this review's action without cancelling a wallet prompt already in progress. The client rechecks the connected account before passing a request to [Adena](https://docs.adena.app/integrations/transactions/sign-and-send-a-transaction.md). There is no automatic signing or retry of a submitted order.

These controls are local integration checks. No live wallet approval, public trade, chain deployment or LEAF issuance is needed to exercise them. Before independent live use, review current contract code and deployment identities, test with a separate wallet on a permitted network and verify token-specific allowance, gas and storage behavior.

## Build, test and roll back

From the source root, Python 3.11+ can create the file without network access. The inline style and script hashes are regenerated from the same sources as the dashboard.

```sh
python3 -B tools/build_market.py Portleaf-Markets.html
python3 -B -m unittest discover -s tests -p test_pools.py
node --test tests/pool-order.mjs
```

Open the saved file locally. Add `?lang=ko&lite=1` for Korean and manual refresh, or `?chain=onyx` for the test network. When hosting it as a standalone page, serve the exact bytes as HTML over HTTPS and allow its embedded content policy. The dashboard route `/Portleaf-Markets.html` serves an attachment. The file makes no wallet calls and includes no third-party scripts, analytics or remote fonts. Regenerate the file after source changes.

The existing gateway needs the updated Python modules and matching dashboard assets. The optional build step uses Node's built-in Brotli encoder. Node is unnecessary for serving these assets.

```sh
python3 -B tools/compress_public.py
```

Include `build/public-br/` with the release for Brotli. Each filename is the hash of original public bytes. The header protects compressed bytes against incomplete copies. Missing, outdated or damaged files fall back to gzip or identity. Static validators work across encodings. Only public assets qualify for precompression. No wallet, cookie, address response or live quote is written to this directory.

With the [local browser prerequisites](../README.md#verify), run the standalone test without a server. Use `tools/check_preview.py --full` from the README for the whole application. The direct browser tests below use a disposable local dashboard on port 8188.

```sh
node tests/market-file.cjs
node tests/pool-browser.cjs
node tests/market-cost.cjs
```

The focused fixtures check a new pool before and after its first fill, invalid amounts, stale responses, a changed account, an unrecognized token, two fee tiers, multi-pool reconciliation and a declining wallet. The cost test advances twenty empty blocks, then covers a trade, a gap and an expired fill. Re-run the live read checks when the network, RPC hosts or router implementation changes. A visible heading must distinguish unavailable history, an observed head and delayed balances.

Stage an entire matching directory, keep the previous one and restart only the dashboard gateway when switching releases. The market needs no ledger migration or scheduled task. Restore the previous directory and gateway to roll back. Keep a copy of the old standalone file if distributing it separately. Browser watchlists and cached public snapshots are local preferences and can be cleared without affecting chain data.
