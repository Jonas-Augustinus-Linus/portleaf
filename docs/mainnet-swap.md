# Mainnet swaps through Adena

[Open the swap page](https://portleaf.pages.dev/trade) to request a quote without a wallet. This experimental page uses real assets. It calls the existing [GnoSwap router](https://gno.land/r/gnoswap/router$source) on [gnoland-1](https://docs.gno.land/resources/gnoland-networks/). Portleaf needs no new mainnet package, custody account, signer service or token. The hosted dashboard, its practice ledgers and the Onyx file and payment realm continue to work independently.

## Make an informed choice

1. Pick a pair and enter an amount. The quote simulates an exact input against one specific pool. If two fee tiers are available, compare both. Rates can differ substantially. There is no best-price guarantee.
2. Check the minimum you accept. Allowed tolerances are 0.1%, 0.5% and 1%. The initial selection is 0.5% unless carried from your reviewed quote. The displayed difference compares the output after fees to the latest marginal pool price. A difference of at least 3% or a community token adds an explicit risk acknowledgement. Thin pools can return very little. A small difference does not establish fair value.
3. Use the [Adena extension](https://adena.app/) on the official page. Check the account, network, full token paths and all messages before approving. Review the gas fee and any storage deposit in the wallet. Leave GNOT available. Gas can be charged even when a transaction fails. Portleaf adds no fee. Network and GnoSwap fees can change.
4. After approval, check the transaction ID in Adena and use **Check on-chain receipt**. Confirmed transactions cannot be reversed. If the result is missing or uncertain, inspect the wallet history before retrying. Portleaf never automatically resends an order.

## Supported paths

| Input | Receive | Pool fee |
| --- | --- | --- |
| WUGNOT | GNS, BUBBLE | 0.30% |
| WUGNOT | GNOMIC | 0.30% or 1% |
| WUGNOT | PERUN | 1% |
| GNS | GNOMIC, PERUN | 1% |
| BUBBLE | GNOMIC, PERUN | 1% |
| GNOMIC | PERUN | 1% |

All ten pools support both directions when liquidity and current contract checks permit. The complete token paths, pool IDs and six-decimal scales live in [trade-core.js](../dashboard/trade-core.js). A listing on DEX cannot enable a new route. Listings and inclusion in the fixed catalogue are not endorsements.

Paying in GNOT uses the [WUGNOT wrapper](https://gno.land/r/gnoland/wugnot$source) first, with a minimum of 0.001 GNOT. In the other direction you receive WUGNOT. Choose **Wrap** and reverse the direction to convert it to GNOT in a separate transaction. The conversion ratio is 1 to 1. Each conversion still has network costs.

## What the browser does

- Opening the page loads local resources and one translation. A dashboard link may carry a pool, side, amount and tolerance in a temporary URL fragment. The page removes it from the current URL and requires a fresh quote. The fragment cannot set a wallet, recipient, endpoint, arbitrary contract or authorization.
- The browser reads the public node at [rpc.gno.land](https://rpc.gno.land/status). The node sees the query and your network address. After explicit [connection](https://docs.adena.app/integrations/establish-connection), it also sees the public wallet address for balance and allowance checks. The page holds that address in memory. To revoke connection permission, remove the site in Adena as well. Never enter recovery words on this page.
- A [simulation](../dashboard/trade-rpc.js) checks the exact pool, input and direction, router version, fee and block age. Review checks known entry-point file digests. This detects certain changes. It does not audit dependencies, guarantee execution, or remove trust in the public node, hosting service, wallet and contracts. The quote window is 45 seconds from block time. The router deadline is 120 seconds from that block time.
- The [wallet adapter](../dashboard/trade-wallet.js) rechecks account, network, funds and allowance, and simulates again when the block advances. It constructs the [wallet request](https://docs.adena.app/integrations/transactions/sign-and-send-a-transaction) locally. Only the official top-level origin can open it. A swap can include Deposit, an Approve scoped to the input when needed, then [ExactInSwapRoute](https://docs.gnoswap.io/contracts/router/exact_in.gno). A sufficient pre-existing allowance is reused. Any unused prior approval can remain in effect.
- Receipt lookup sends only the public transaction ID, network and receipt view to the dashboard. The page checks chain, transaction, signer, action, message count, block result and gas match. A successful swap must also match the token paths, paid amount and minimum output. An unavailable index can delay confirmation. A withdrawal receipt checks the transaction identity and action without independently decoding the withdrawal argument.

## Test and maintain

Run `node --test tests/trade.mjs` for route and amount checks, then `node tests/trade-wallet.cjs` with the project’s browser test dependencies. All browser requests and wallet calls in this test are local fixtures. The optional `node tools/check_trade.mjs` uses public read-only data for all directions, conversions and entry-point checks. It uses no extension and cannot establish a funded fill.

Treat changes to the approved origin, router, token interfaces, allowance behavior or pinned sources as a new review. Check the actual on-chain code before replacing a fingerprint. If the checks fail, pause that route. Keep the last verified build for rollback.
