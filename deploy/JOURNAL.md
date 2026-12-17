# Journal, forum and demo isolation

The journal is an independent Gno **development** ledger. It runs
`gno.land/r/demo/portleaf/journal` for records, transfers and historical posts,
`gno.land/r/demo/portleaf/forum` for new topics and replies and, on previously provisioned installations,
`gno.land/r/demo/portleaf/leaf` for the [v1 pool](LEAF.md). The [v2 comparison](REWARDS.md) runs on scratch ledgers only.
A new journal starts without either LEAF pool.
The chain ID must be `dev`. Only dedicated LEAF pools accept attached coins. Changing the dashboard network affects
public reads only. It never moves journal writes to Onyx or mainnet.

## Add the journal to an existing private installation

Keep the Drive and payment workers running. Their data, validators, sessions,
version links and credentials stay in place. Inspect the existing service
files and overrides before changing the hub. Follow the
[storage guide](PERSISTENCE.md) to build and test a separate compatible runtime
including the journal genesis. Use fresh release directories owned by root.
Leave the runtime used by the other two workers intact.

1. Record the running worker PIDs, dashboard target and a known payment proof
   and file digest. Check that loopback port 8193 is free. Check for a
   pre-existing journal unit, state, snapshots, symlinks or credential. If
   any exist, identify the original journal before proceeding.
2. Install the root Python modules, `journal/`, `forum/`, `leaf/`, `hub/`, `web/` and
   `dashboard/` together. Point `/srv/portleaf/current-journal` to this
   release. Include the journal modules with every hub release. Render
   [the unit](portleaf-journal.service.in) with the actual Gno runtime path
   and install it as `/etc/systemd/system/portleaf-journal.service`. Install
   the matching [ledgerctl](ledgerctl) with root-only execute permission.
3. Run `systemctl daemon-reload`. **Only on a new, empty journal** run
   `/usr/local/lib/portleaf/ledgerctl journal init` once. Enable and start
   `portleaf-journal.service`. Verify readiness and private state ownership.
   Use [the recovery steps](PERSISTENCE.md) for an existing ledger.
4. Add the journal dependency and `JOURNAL_PORT=8193` from the
   [hub template](portleaf-hub.service.in). Preserve the configured origin,
   all other ports and any private settings. Reload the unit definitions.
   Switch only the dashboard link atomically and restart the hub.
5. Check all three ledgers through the original private HTTPS site. Confirm
   `/journal/head` reports the exact realm, chain and `persistent: true`.
   Confirm five boards at `/journal/boards` and read the script-free page at
   `/r/demo/portleaf/journal:en/boards`. Verify the old worker PIDs, receipt
   and file. On failure restore the previous dashboard link and hub settings.
   Keep all state directories and credentials intact.

For later dashboard-only releases the journal PID must also stay unchanged.
A code update to the hub cannot migrate a deployed Gno package. Treat any
change to the ledger realm, runtime or database as a separate migration.
Test with `python3 -B tools/check_journal.py` on an isolated machine with the
matching binaries on PATH. It creates disposable data, interrupts and reopens
the journal, compares the original proofs, restores a cold snapshot and
confirms a new reply. Use `ledgerctl journal backup` only with that worker
stopped. Keep access to the encrypted keyring credential and corresponding
host key. Same-host snapshots do not protect against losing the host.

## Upgrade an existing journal

For an existing journal, keep the existing chain,
validator, keyring, sessions, genesis, runtime and URLs. Do not run init or
replace a live volume. Use the matching private or isolated demo paths in
every step. Rehearse with disposable data before making changes.

1. Check the configured installation and the previous dashboard and
   journal release links. Save the current service state and verified proofs.
   Stage new, root-owned releases with matching Python modules and all
   sets of Gno sources. Keep the old releases. Update the matching
   `ledgerctl` wrapper with the correct private or demo root.
2. Pause journal writes and stop only the appropriate journal worker.
   Verify a cold backup. Preserve a recovery copy independently of the
   rotating snapshots. Point that worker’s release link at the new code.
3. If the compact forum is missing, run
   `/usr/local/lib/portleaf/ledgerctl journal add-forum` on the **private** installation. This offline action creates a local dev
   package using the existing development treasury. Existing topic numbers
   and board codes form a fixed list of allowed legacy reply targets.
   No prior messages are reposted. The installer checks the package
   source and creator, closes and reopens the databases, compares the
   original records and saves a snapshot. Repeating it verifies the same
   code. An ordinary startup cannot install a missing package.
   Leave the existing LEAF provisioning unchanged. The [v1 notes](LEAF.md) cover legacy recovery.
4. Start the journal. For existing v1 pools check `/journal/leaf/state` and the original issuance receipt. Verify `/journal/head` reports `dev`, persistence,
   the expected main journal and `forum.realm`. Check the five boards,
   old links and proofs. Confirm that
   `/journal/estimate/general/0/10/300` returns positive gas and deposit
   amounts without a browser wallet, transaction or change in entry count.
   Activate the matching dashboard and recheck through HTTPS.
5. A failed upgrade must keep the original database and recovery copies.
   Before the first compact write the original worker can still serve its
   records. Once compact posts exist, keep a compatible reader and ledger
   together. Reverting the reader alone could hide entries or reassign links.

New test installations provision the second realm after creating the
single-realm genesis. Existing installations always use the offline upgrade.
If an old snapshot predates this upgrade, restore it with the matching
original release in isolation, check its proofs and repeat the upgrade.

## How the compact forum works

The dev realm stores one text record per post. It contains the wallet,
block height, time, board, parent number, original title if present, and
body. A reply references a topic and inherits its title. The on-chain call
validates the SHA-256 of the body and expected append position. Each
storage page holds 16 records. The installer reserves eight empty pages.
Beginning with post 129, a new page costs more every 16 entries. This
number is shared across all boards and includes replies.

At startup, the worker merges journal and forum records by block height
on this single-writer dev chain. It rebuilds topic lists, reply ordering
and account history in memory, with at most 64 cached post bodies.
The stable public entry ID reflects this combined order. A receipt
includes the source realm and, when needed, its local `sourceId`.
Proof lookup re-reads the stored body, compares the exact transaction
arguments, payment and deposit ceiling and checks execution events.
Earlier records retain their original links, bodies and transaction IDs.

## What a visitor can do

- Browsing and composing a draft require no wallet enrollment. A pause
  while typing triggers a same-origin estimate for the board, topic and
  lengths only. The review lists the gas fee, stored amount, expected
  deposit and maximum combined balance. A separate confirmation
  starts a pair of server-managed test accounts if required. A browser
  cookie selects the pair. See [session limits](PERSISTENCE.md).
- `Post` appends a topic or reply. A topic has a board and a title up to 128
  UTF-8 bytes. A plain-text body fits in 4,096 bytes. A reply inherits the
  title and board. Each page holds eight posts. The latest reply moves a
  topic to the top. The original body and digest remain unchanged. Neither
  the app nor the realm offers edits or deletions. Post a reply for corrections.
- To reply to one post, use the reply button on that post. The first line
  of the recorded text is `>>N`, where N counts from one within this topic.
  The number and newline count toward the byte limit and the digest. The
  composer previews the exact text. The dashboard links only to earlier
  positions in the same topic. The original author's identity and words
  are never inserted automatically. The position is a reader convention,
  and carries no signature or endorsement from the referenced author.
- The post number links to `#forum/topic/TOPIC/post/ENTRY`. The reader
  resolves the entry by its ledger ID. Unrelated records may occur between
  two replies. The separate proof link opens that exact journal entry.
  Hiding an author is a local reading preference. Other browsers, the
  script-free reader and the original proof can still display those posts.
  Offline HTML includes visible posts on the selected page only. Preserve
  the displayed SHA-256 separately to compare those saved bytes.
- **Latest topics** reads the first eight rows of each active board, then
  takes the eight highest latest entry IDs. If a board is unavailable
  the view flags the partial result. The index does not fetch topic bodies.
- **Following** is opt-in per browser. Only the board, topic ID, a SHA-256
  of the original first-post metadata and a reading position are saved.
  The tag prevents a reset ledger from silently replacing a topic with an
  unrelated post that reused the same number. Open the new reply count to
  jump to the next post. **Mark through this page as read** explicitly moves
  the marker forward. Following and marking never send a journal write.
  Clearing site storage or using a different origin loses these preferences.
- `Save` accepts up to 32 KiB per record. A reduced photo contains the
  re-encoded image. A file fingerprint contains its SHA-256 and byte count.
  A YouTube link records a canonical URL. Retain the original file or video
  independently. Repeating a save of identical bytes on the same account
  returns the original record without an additional write.
- `Send` moves six-decimal USD-test units only between enrolled journal
  accounts. Each newly enrolled test account starts with 100 units. There
  are no reserves, redemption, external stablecoin transfer or bridge.
  USD-test is separate from the swap simulator and the payment ledger.

| Action | Test gas fee in TEST GNOT | Maximum storage deposit in µgnot |
| --- | ---: | ---: |
| Send | 0.015 | 600,000 |
| Compact post or reply | Quoted per entry | Simulated deposit + 1,000 |
| Save up to 2,048 bytes | 0.012 | 600,000 + 100 per stored byte |
| Save 2,049 to 32,768 bytes | 0.018 | 600,000 + 100 per stored byte |

For a post, the worker sends a same-size example and a blank signature to
the local `.app/simulate` endpoint. It reads the storage event at the
current append position. The test fee in µGNOT is 110% of simulated gas
divided by 1,000, rounded up, plus 450 µGNOT for input-dependent costs.
It is capped at 30,000 µGNOT. The maximum deposit cannot exceed 600,000
µGNOT. After consent, the worker rechecks the exact bytes, wallet nonce
and quote. A stale slot, altered quote or higher requirement stops
publication. The user must review a new estimate. The final call carries
the agreed fee, maximum deposit and append position. No automatic retry
publishes a post. The display-only fiat comparison can expire or be
unavailable. It never affects the transaction.

These are the configured dev limits. The deposit ceiling is separate from
the fee. A chain reset, roll-back, data loss or shutdown can remove access.
Anyone with site access can read shared records. Never submit keys, recovery
phrases, identifying information or material that cannot safely remain public.

## Verify a record

Open `#record` to compare an exported JSON proof with this installation.
The browser checks the body digest and compares the entry, block time and
transaction ID to the active journal. The worker reads the original block,
compares the transaction hash and queries the realm. Both belong to the
same operator. This comparison depends on the operator, network and browser.
It cannot certify authorship, independent consensus, content accuracy or
permanent availability. Preserve a separate trusted reference to compare.
Check history after an interrupted write before trying again.

## Isolate a public trial

Use a separate installation for every public trial. A second hostname on
the private application would expose its shared ledger.

- Allocate separate loopback ports, systemd units and users, encrypted
  credentials, temporary directories, state, snapshots, validator keys,
  wallet sessions and hub database. Start new empty trial ledgers. Never
  point the trial at private workers or copy their state. Verify all
  `current-*` links and maintenance script paths against the trial root.
- Set `PORTLEAF_PREVIEW=1` and a dedicated `PORT_ORIGIN` on the trial hub.
  Leave Telegram credentials out. Check that the app displays its preview
  notice, `/signer.js` and alert actions return 404, and alert status is
  disabled. Do not expose the worker, Gno RPC, peer or Gnoweb listeners.
- Use a dedicated HTTPS edge. Validate the exact external host and write
  origin before forwarding to the trial hub. For a rotating tunnel, replace
  the host and origin with the fixed internal trial origin only after
  validation. Never trust client-supplied identity or proxy headers.
  Keep the gateway method, content type, request size and same-origin
  checks. Limit account creation and uploads at the edge. Include
  `/journal/leaf/start` alongside `/journal/start`. Each service caps enrollment
  at 128 active browser sessions for each wallet type. Monitor disk and error rates.
- Serve the public origin through the trial edge only. Keep private traffic
  within the authenticated tailnet. Check anonymous reads on each origin,
  verify that private example receipts and files are absent in the trial,
  and confirm that the private address and original records still work.
  Keep credentials, cookies and actual post bodies out of logs.
- A temporary hostname can change on tunnel restart. Cookies and previously
  shared links are tied to that hostname. Closing a tunnel does not erase
  ledger contents or downloaded copies. Preserve the operator's backup
  policy and keep a way to restrict access to the site if abuse occurs.
