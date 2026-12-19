# Private installation

Keep the four services on loopback. Only the gateway belongs behind a private authenticated HTTPS origin. The development nodes use persistent private test keyrings and independent ledger directories. Do not proxy their RPC, native Gnoweb listener or worker ports. Use a separate installation and separate workers for a public demo. See the [isolation checklist](JOURNAL.md).

For the dashboard to follow browser preferences, pass through `Accept-Language` and `Cookie`. A proxy with `proxy_pass_request_headers off` needs explicit rules for both, including `proxy_set_header Accept-Language $http_accept_language;` in nginx. Keep the HTML response private and uncached. Check the `Content-Language` header and the embedded dictionary’s source on a fresh request with `Accept-Language: fr-CA` and then with an unsupported language. Expect French first and English second. A manual setting uses the `leaf_lang` cookie and has priority over the browser.

## Layout

| Path | Purpose |
| --- | --- |
| `/srv/portleaf/current-dashboard` | Read-only source including the root Python files, `hub`, `dashboard` and `web` |
| `/srv/portleaf/current-lab` | Read-only source including `*.py` at the repository root, `realm`, `examples` and `web` |
| `/srv/portleaf/current-native` | Read-only source including `*.py` at the repository root and `native` |
| `/srv/portleaf/current-journal` | Read-only source including the root Python files, `hub`, `dashboard`, `web`, `journal`, `forum` and `leaf`. See [in-place upgrade](JOURNAL.md#upgrade-an-existing-journal). |
| `__GNO__/bin` and `__GNO__/gno` | Matching `gnokey`, `gnodev`, `portleaf-node`, `gnoweb` executables and Gno v1.8.1 source |
| `/var/lib/portleaf-ROLE` for `lab`, `native` and `journal` | Per-service `live/` data, plus up to three recent cold copies under `snapshots/` |
| `/etc/portleaf/ROLE.cred` for each ledger | Host-encrypted keyring credentials required at every boot |
| `/var/lib/portleaf-hub` | Private SQLite state, managed by the gateway systemd service |
| `/etc/portleaf/telegram.cred` | Optional encrypted credential that belongs to this host |

For a new installation follow [the storage runbook](PERSISTENCE.md) alongside these steps. If a temporary worker is running, keep it alive until migration and recovery tests have passed.

1. Choose a server with systemd, Tailscale and Python 3.11 or later. Install the Gno tools and the code above as unprivileged-service-readable, root-owned files. Point each `current-*` link at the corresponding versioned directory.
2. Render the four `*.service.in` templates in this folder. Replace `__ORIGIN__` with the exact private HTTPS origin including the port, without a trailing slash. Replace `__GNO__` with the root above. Check for pre-existing services and ports first. Install each resulting file without the `.in` suffix in `/etc/systemd/system`. Verify the units and run `systemctl daemon-reload`. Install `ledgerctl` and provision each empty ledger once, as described in the runbook.
3. Enable and start `portleaf-lab`, `portleaf-native`, `portleaf-journal` and `portleaf-hub` in that order. The lab uses 8186. The native worker uses 8191 with Gnoweb at 8192. The journal worker uses 8193. The hub uses 8188. The native ports differ from the laptop defaults.
4. Expose only `http://127.0.0.1:8188` through Tailscale Serve on a dedicated private HTTPS port. Use the exact origin from step 2. Keep Funnel off. The proxy must preserve the host and replace user identity headers. Restrict access in the tailnet. A share link alone does not grant access.
5. Read `/api/state`, `/native/state/0` and `/journal/head` through the private origin. Expect `chain=dev`, `persistent=true` and three different realm names. Check `/r/demo/portleaf/v1:en/functions` and the wallet page. Verify the existing development receipts before and after a gateway update.
6. To roll back the gateway, point only `current-dashboard` at a compatible version and restart `portleaf-hub`. Keep the workers, their credentials, the Gno runtime and the data directories paired. Read the [recovery procedure](PERSISTENCE.md) before rolling back a worker.

## Telegram

A Telegram token is optional. The bot must be dedicated to this app with no webhook and no other long-polling process. Use a private chat. Never paste credentials into a chat, command line, URL, repository, unit file or ticket.

- Install [load-bot](load-bot) as `/usr/local/lib/portleaf/load-bot` owned by root, mode 0700. The setup uses SSH with a known host key and batch authentication. Verify the host independently before use. The service must be the marked Portleaf gateway unit from this folder.
- Run `python3 -B tools/setup_telegram.py --target root@your-private-host --terminal` on your own interactive terminal. A hidden prompt reads the token. Omitting `--terminal` instead opens a one-use loopback listener and prints a short-lived local link. Do not share that link.
- The helper checks Telegram `getMe` and `getWebhookInfo`. It sends the token via SSH stdin to `systemd-creds`. It refuses to replace an existing credential. The encrypted credential is unlocked using the server's host key when the service starts. Root on that host can access it. A host migration requires provisioning again.
- Open **Alerts** and request a one-use link. Start the dedicated bot in a direct Telegram chat. Enter the six-digit code on the same browser. Pairing expires after five minutes and five incorrect code attempts invalidate it. The site never asks for the bot token.
- Address, price and bridge alerts start disabled. You can follow one Gno address on one network and one GNOT price threshold in any of the 15 display currencies. Existing USD thresholds retain their unit. Changing the unit clears the form value and establishes a new baseline after saving. The private `/price` command uses the saved alert unit. Missing prices never fall back to another unit. A new watch starts with the next indexed block. A price crossing requires a prior observation. Polling runs roughly every 100 seconds when the gateway and bot are available. Address notices are best-effort, limited to the newest three of the latest 20 actions per pass.
- The bridge setting watches both GNOT and BUBBLE mainnet flags. Its first fresh snapshot sets a baseline. Higher Gno blocks can send one summary if a flag changes. Stale or unavailable reads cannot update the baseline. Brief changes between observations may be missed. The private database keeps the latest reference block and pause flags until this setting is disabled or the chat is unlinked. A delivery attempt is recorded before sending to avoid duplicate alerts on uncertain responses.
- A payment issuer can opt in to a single delivery attempt for each open test invoice. The service checks the session and issuing wallet, pins the ID and reference and retrieves the development proof before sending a minimal receipt. Pending references are private service state. Delivery is best-effort and does not retry after an ambiguous Telegram response. Unfollow from Alerts, disconnect from the site, or use `/stop`. Reopening an invalidated test chain will not restore old invoices.
- Supported commands are `/help`, `/last`, `/balance`, `/chain`, `/bridge`, `/price` and `/stop`. The bot cannot sign or submit transactions. Telegram receives the chat ID and selected message text. The gateway stores a hashed browser session binding, chat ID, settings, cursors, pending references and update offsets. Never log bot API URLs, secrets, cookies, personal messages or database contents.
- If a bot is revoked, stop its use, revoke it through BotFather and deliberately rotate the encrypted credential on the host. Disconnect existing sessions first. The installer never replaces a configured bot on its own.

## Local assets

The dashboard loads [noble-hashes](https://github.com/paulmillr/noble-hashes) only for large file checks. The bundled MIT notice is part of `dashboard/sha256.js`. The committed file is sufficient. Its SHA-256 is `cf9c277038e8951e9c5400caa635819d28e00c0f654d080e7f51586d308731cc`.

To reproduce it in a fresh scratch directory, use npm tarball `@noble/hashes@2.5.0` with SHA-512 integrity `SJV8dKyHXdSX3YveupF9LGoP5fzCZVsB0uC9m30zc0b3/K6yElQq4VKAaCnw06yr2/sznoE7FrBBFRVtiUi7nA==`. Verify the tarball, unpack into `package/`, and use esbuild 0.28.2.

```sh
printf 'export {sha256} from "./package/sha2.js"\n' > entry.js
esbuild entry.js --format=esm --bundle --platform=browser --target=es2020 --minify --legal-comments=none --outfile=sha256.js
(printf '/*! @noble/hashes 2.5.0 | esbuild 0.28.2\n'; cat package/LICENSE; printf '\n*/\n'; cat sha256.js) > bundled.js
sha256sum bundled.js
```

The rest of the UI uses browser modules and CSS with local fonts. Only test tools use npm dependencies. The application ships no wallet seed or public deployment credentials.

## Standalone receipt and Drive tools

Ship `dashboard/Portleaf-offline.html` as a download from the same version of the gateway. The dashboard uses `dashboard/reference.js` to compute the same request reference as the offline tool and the Gno realm. After changing those files, `dashboard/connect.js`, `web/lock.js`, `web/lock-ui.js`, SHA-256 code or the files in [offline](../offline), rebuild from the project root with esbuild 0.28.2 available on PATH, or set ESBUILD to its executable path.

```sh
python3 -B tools/build_offline.py
python3 -B tools/build_offline.py --check
node tests/offline.cjs
node tests/offline-drive.cjs
# With the local launcher running
node tests/private.cjs
```

The build also produces `offline/Portleaf-drive.html` for the source and team bundles. It uses the same version validator as Drive and embeds only the required strings. Rebuild after changing `web/backup.js`, `web/zip.js`, the Drive translations or the recovery panel. This tool is separate from the served files and adds no bytes to the home page or receipt downloads.

The build also updates the offline checker digest in `dashboard/archive.js`. Deploy both files together. A mismatched checker stops the ZIP export. Browser tests decode the downloaded ZIP with Python's standard library and compare its entries with the checked files. They exercise plain, encrypted, fingerprint-only and empty attachments as well as deliberately changed files.

The standalone recovery panel can open an exported Portleaf .jwe file and its matching .jwk entirely locally. Never host, log, ship, preview or archive users’ .jwk files. Keys are client-side test material. Every key file contains the original name in plain text.

The build includes the MIT notice and embeds both script and style hashes in the content security policy. The browser test opens a local file with its network disabled. This page never confirms a payment or the identity of a payer.

## Dedicated swap page

Keep the dashboard, practice ledgers and [mainnet swap page](../docs/mainnet-swap.md) separate. Ship `trade.html` at `/trade`, its local scripts and stylesheet, all five trade dictionaries and the matching shared modules from one build. Apply `gateway.TRADE_POLICY` only to that HTML response and use `Cache-Control: no-store`. The page needs direct read access to https://rpc.gno.land. Other pages retain their existing content policies. Continue excluding `signer.js` and `transfer-form.js` from public assets. The dedicated wallet adapter restricts approval to the top-level production origin. Review this restriction before adding a custom domain.

To disable this page, roll back the public bundle and both dashboard releases together. Leave the ledger services and data directories in place. Check that the public demo still blocks its private routes and that both old file revisions and existing wallets remain available. A site rollback cannot reverse a signed transaction.

## Private dashboard update checklist

The [journal upgrade](JOURNAL.md#upgrade-an-existing-journal) preserves already installed [v1 pools](LEAF.md). The [v2 experiments](REWARDS.md) use ephemeral or temporary test data only. There is no v2 provisioning command for a site. The steps below cover subsequent dashboard-only releases.

- Compare the candidate commit with the deployed version. Check local test results and any review or CI status separately. Run `python3 -B tools/check_preview.py --full` on a separate development machine with free loopback ports.
- Record the current dashboard link, the three ledger process IDs and the exact JSON for a known test receipt. Confirm the gateway still serves only private HTTPS. There is no database or ledger migration for Drive backups.
- Stage the whole dashboard in a new directory. Verify all file hashes and imports as the gateway account before switching the link. The receipt exporter and Drive backup both use `web/zip.js`. Include all of `web`, `dashboard`, `hub` and the root Python files together. The standalone lab also needs its matching `server.py` when installed separately.
- Switch the dashboard link and restart only the hub. Confirm the ledger process IDs and known receipt are unchanged. Reopen the original receipt, download its offline ZIP, and check a sample Drive ZIP without publishing it. Check all supported languages and the lightweight home page.
- Monitor service restarts, response times, HTTP errors and receipt consistency for 15 minutes. If a required asset, ledger read, verified receipt or export fails after the switch, restore the previous dashboard link and restart only the hub. Verify the same records again. A dashboard rollback cannot recover a restarted development chain.
- Keep the private origin restricted to the tailnet. Do not include exported user files, demo wallet state or credentials in a source release.
