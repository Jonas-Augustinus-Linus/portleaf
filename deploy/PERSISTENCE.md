# Persistent private Gno ledgers

## What survives a restart

| State | Location and lifetime |
| --- | --- |
| Test wallets and treasury | Each worker owns an encrypted `gnokey` keyring in `live/keys/`. Its unlock credential is loaded by systemd. |
| Gno state and transactions | `live/chain/` contains Pebble databases, consensus logs and a private validator. Bootstrap material is in `live/genesis.json`. |
| Receipts from a migrated dev chain | `live/history.json` holds original transaction bytes and block times. New blocks continue above the old tip. |
| Browser access and recent Drive activity | `live/ledger.sqlite` stores session digests, address mappings, an expiry and the last 20 Drive events per wallet. It also records the last acknowledged transaction and any incomplete upload. |
| Dashboard alerts | The gateway has its own private state directory. Keep that directory separate from all three ledgers. |
| Personal decryption keys | Only the device that saved the key has it. Keep each recovery key separate from its ciphertext. |

The three roles are `lab`, `native` and `journal`. They use the development chain ID `dev`. Never exchange their data, credentials or validators. Shared records remain readable by testers with access. Use test files and test assets only.

The private gateway sets Secure, HttpOnly, SameSite=Strict cookies. A recognized wallet receives a persistent cookie on start or on a state read. A returning user needs the same browser profile and cookie. The server renews access on use, at most once a day. After 90 days of inactivity the mapping expires. Clearing cookies, changing host or using a different browser can also end access. A public address cannot authorize signing. The site has no wallet recovery by address. These cookies are unrelated to an external wallet extension or an optional watch-only address.

## Build and verify

Use Linux, Python 3.11 or newer, a systemd release with encrypted credentials, and matching Gno v1.8.1 tools. See [the local setup](../README.md) for `gnokey` and `gnodev`. For the disk node, use the complete [v1.8.1 source](https://github.com/gnolang/gno/tree/v1.8.1) and its original module checksums. The build uses stock Gno packages and Go modules. It does not modify the upstream checkout.

```sh
export GNOROOT=/absolute/path/to/gno
deploy/build-ledger "$GNOROOT" /absolute/path/to/runtime/bin
export PATH="/absolute/path/to/runtime/bin:$PATH"
python3 -B tools/check_storage.py
python3 -B tools/check_journal.py
```

The storage integration check uses fresh localhost ports, isolated development wallets and a scratch directory. It imports both histories, verifies a paid invoice, creates and revises files, stops processes during a write, reopens the same wallets, restores a verified snapshot at new paths, and tests missing state and credential failures. It never opens the installed ledgers.

The journal check starts a separate empty Gno node. It registers test accounts, publishes records and replies, checks nonce conflicts, forces process death, reopens sessions and compares every saved proof after restoring a cold copy. The checks use temporary data only.

### Optional profile for a new v1.9.0 development chain

The installed v1.8.1 ledgers keep their original runtime, validator keys
and directories. Leave the default build command above unchanged for these
installations. The public Gno [v1.9.0 release](https://github.com/gnolang/gno/releases/tag/v1.9.0)
and a local development ledger have different upgrade requirements.

The new profile provisions an Ed25519 consensus key for fresh development
genesis and verifies its type before boot. It requires the full [v1.9.0
checkout](https://github.com/gnolang/gno/tree/fc88fda087bf7cc548bf725bde006feff7643ce9)
and a new output directory. Both profiles validate the selected upstream
module files. The following commands use fresh scratch state only. The
disposable setup also requires the compatible `gnodev` tool described in
the [project instructions](../README.md).

```sh
export GNOROOT=/absolute/path/to/gno-v1.9.0
bin=/absolute/path/to/new-runtime/bin
deploy/build-ledger --fresh-v1.9.0 "$GNOROOT" "$bin"
(cd "$GNOROOT" && CGO_ENABLED=0 GOWORK=off go build -buildvcs=false -mod=readonly -trimpath -o "$bin/gnokey" ./gno.land/cmd/gnokey)
export PATH="$bin:$PATH"
python3 -B tools/check_journal.py
python3 -B tools/check_storage.py
```

Use the new profile only in a separate installation with empty state. Do
not point it at an existing validator, database, credential directory or
snapshot. The tests restore snapshots within the same runtime profile.
They do not exercise an in-place consensus upgrade or recovery across versions.
No mainnet node or transaction is required for these disk checks.

## Install once

Follow the [layout and private network instructions](README.md). Install root-owned, service-readable code and binaries. Ensure the service can traverse the runtime path and read `__GNO__/gno/gnovm/stdlibs`. Only expose the dashboard through an authenticated private HTTPS proxy. All RPC, peer and Gnoweb listeners bind to loopback.

For **empty installations only**, install the rendered units and run the following as the server administrator from the source checkout.

```sh
install -d -m 0755 /usr/local/lib/portleaf
install -m 0700 deploy/ledgerctl /usr/local/lib/portleaf/ledgerctl
systemctl daemon-reload
/usr/local/lib/portleaf/ledgerctl lab init
/usr/local/lib/portleaf/ledgerctl native init
/usr/local/lib/portleaf/ledgerctl journal init
systemctl enable --now portleaf-lab portleaf-native portleaf-journal portleaf-hub
```

The offline helper generates each new [systemd credential](https://www.freedesktop.org/software/systemd/man/latest/systemd-creds.html) in a pipe, encrypted with the host key. Never print a credential, send it to a terminal or store it in the repository. A fresh lab includes the three example files. Each import boots twice and verifies all available versions, wallet state and paid proofs before installing `live/`. Routine startup never initializes a ledger or reseeds the files.

systemd creates private state directories with mode 0700 and a 0077 umask. With DynamicUser, the host may show a symlink into `/var/lib/private/`. The worker reports readiness once it has opened its state, checked its signed history and last acknowledged transaction, handled an unfinished upload and started Gnoweb where applicable. It drains in-flight requests on shutdown. An unexpected child exit triggers a service restart.

## Migrate an existing disposable worker

Keep the source alive and pause writes for the final copy. A disposable process owns the original signing context and browser mappings. The block history alone cannot recover signing access.

1. Use the application's in-process `ledger_admin.export_dev` during an authorized upgrade. It takes the node lock, copies its encrypted keyring, rotates **only the copies** with `gnokey rotate`, hashes browser identifiers, collects signed transactions and records the source state. Supply the new service credential inside this trusted application context. Never export a raw browser cookie or the original in-memory passphrase. There is no HTTP migration route.
2. Place the completed export in the destination worker's private `incoming/` directory. Provision the matching encrypted credential separately. Keep all material on the private host. The helper refuses to overwrite `live/`.
3. Run `ledgerctl lab import` or `ledgerctl native import` for the stopped **destination**. [The importer](ledger/genesis.go) reissues only the unsigned development package with a new one-use deployer. It preserves treasury and test-wallet account ordering. All signed user transactions must verify. Failed or noncanonical source transactions stop migration.
4. New blocks use an independent local validator. The [disk node](ledger/main.go) uses the full GenesisDoc provider. With the pinned release, the streaming provider ignores the starting height. Historical receipt proofs use the original bytes, times and heights. New receipts use the block store. This preserves transaction evidence across a private development-chain migration. It does not claim identical validator signatures or public finality.
5. Recheck every original block and the unconfirmed queue after pausing writes. Rehearse boot, signature use, new writes and recovery on isolated copies. Compare the original file IDs, revisions, hashes, balances and paid proofs through the gateway. Retain a protected rollback copy before retiring the old service. Remove temporary export material when the rollback copy has been verified.

## Check service continuity

Read `/api/state`, `/native/state/0` and `/journal/head` from the private origin. All must show `persistent: true`. Compare a known paid request at `/native/proof/ID` and a known document at `/native/content/FILE/REVISION` before and after a controlled service restart. For Drive, use `/api/manifest/FILE/REVISION` and `/api/content/FILE/REVISION`. Compare the file bytes and invoice reference. For the journal verify `/journal/boards`, an existing `/journal/entry/ID` when available, and the plain reader at `/r/demo/portleaf/journal:en/boards`. See [journal upgrades](JOURNAL.md).

The worker validates the ledger identity and key inventory, guards against a second writer, and refuses missing stores or a rolled-back tip. An interrupted multipart upload has a journal entry. Recovery only cancels a matching unpublished draft. If Publish already committed, that version remains available.

New uploads check the test balance before opening a draft. A matching draft created before this check may lack the normal cancellation fee. The worker then tries a smaller 25 million gas allowance on the same dev signer. If less than 0.025 TEST GNOT remains, the exact marker moves into `pending_cleanup` in the same database transaction that releases the active slot. The draft still exists. The worker retries on restart and before the same owner uploads. No automatic funding occurs. A mismatched owner, revision or digest still stops recovery. Cancellation may free state but the transaction history retains submitted bytes. Inspect file history or the payment request before retrying an interrupted operation.

## Cold backup and recovery

Each clean worker shutdown keeps up to three distinct local snapshots in `/var/lib/portleaf-ROLE/snapshots/`. Unchanged copies are reused. Each completed snapshot contains `live/` plus `checks.json` with SHA-256 hashes. A forced stop can skip the backup. Committed state lives in the databases and logs continuously. A ZIP downloaded in the browser is a file or receipt export and cannot replace a server snapshot.

For an offline check or backup of one healthy role, arrange a brief maintenance window. The following example uses Drive.

```sh
systemctl stop portleaf-lab
/usr/local/lib/portleaf/ledgerctl lab verify
/usr/local/lib/portleaf/ledgerctl lab backup
systemctl start portleaf-lab
```

If startup fails, preserve the failed store. Inspect mount availability, file permissions, free space, the expected credential and the service journal. Never run `init` to repair a deployed service. To recover an explicitly selected snapshot, first review how much newer state it would omit. Stop the affected worker, retain its current `live/` intact under a separate private name, then run the restore command using the directory name of a verified snapshot.

```sh
/usr/local/lib/portleaf/ledgerctl lab restore "$snapshot_name"
/usr/local/lib/portleaf/ledgerctl lab verify
systemctl start portleaf-lab
```

Use `native` and `portleaf-native` for the payment ledger. The helper verifies the full manifest, boots a separate copy and checks every readable file version and paid proof before installing it. It refuses existing live data, unknown snapshot names and mismatched credentials. Compare expected receipt references and files again before accepting writes. Keep a separate cold copy of the stopped hub's SQLite directory when changing its storage.

These snapshots protect against service restarts and some operator mistakes. They share the server disk and require the corresponding encrypted credentials and systemd host key. They cannot recover from loss of the only disk or the host key. Keep the private state out of Git, static web roots, team review ZIPs and public logs.
