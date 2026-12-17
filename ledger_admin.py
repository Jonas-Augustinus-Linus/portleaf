"""Explicit offline provisioning and cold backups after worker shutdown."""
import argparse
import hashlib
import json
import os
import re
from pathlib import Path
import shutil
import sqlite3
import subprocess
import tempfile
import time

from durable import (COOKIE_AGE, Ledger, ROLE, SCHEMA, SessionBook, password_from_service,
                     private, require, seal, service_directory, token_hash, wallet_set)
from native_node import NativeNode
from journal_node import JournalNode
from port import DevNode, ROOT


def node_class(folder):
    return {'native': NativeNode, 'realm': DevNode, 'journal': JournalNode}[folder]


def encode(data):
    return json.dumps(data, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()


def snapshot(node, folder, accounts):
    """Check each revision by reading the bytes back from Gno, not just the file index."""
    state = {}
    files = []
    for address in sorted(accounts):
        row = node.state(address)
        row.pop('height')
        row.pop('persistent', None)
        state[address] = row
        if folder == 'journal':
            continue
        page = 0
        while True:
            listing = json.loads(node.render(f'mine/{address}/{page}'))
            for file in listing['files']:
                for rev in range(1, file['revision'] + 1):
                    meta, raw = node.read_file(file['id'], rev)
                    require(meta['owner'] == address and meta['digest'] == hashlib.sha256(raw).hexdigest(),
                            'file mismatch')
                    files.append(meta)
            if not listing['more']:
                break
            page += 1
    invoices, proofs = [], []
    if folder == 'journal':
        for number in range(1, node.state(None)['last'] + 1):
            # Read each committed payload and transaction back, including
            # events older than an owner's most recent history page.
            item = node.proof(number)
            item.pop('content', None)
            (proofs if item['entry']['kind'] == 'send' else files).append(item)
    if folder == 'native':
        for number in range(1, node.state(None)['requests'] + 1):
            bill = node.invoice(number)
            invoices.append(bill)
            if bill['status'] == 'paid':
                proofs.append(node.proof(number))
    return dict(state=state, files=files, invoices=invoices, proofs=proofs)


def export_dev(node, sessions, folder, destination, new_key):
    """One-time in-app upgrade. Rotate copies via gnokey. Never save a bearer cookie or the old passphrase."""
    require(not getattr(node, 'ledger', None) and folder in ROLE, 'expected disposable development node')
    require(len(new_key) == 65 and new_key.endswith(b'\n'), 'expected fresh service credential')
    destination.mkdir(mode=0o700)
    with node.lock:
        doc = node._rpc('/genesis')['genesis']
        pkg = doc['app_state']['txs'][0]['tx']['msg'][0]['package']
        require(doc['chain_id'] == 'dev' and pkg['path'] == ROLE[folder], 'unexpected source ledger')

        def height():
            return int(node._rpc('/status')['sync_info']['latest_block_height'])

        end = height()
        blocks = []
        for number in range(1, end + 1):
            block = node._rpc('/block?height=' + str(number))['block']
            header = block['header']
            txs = block['data']['txs'] or []
            require(int(header['height']) == number and header['chain_id'] == 'dev', 'incomplete history')
            if txs:
                result = node._rpc('/block_results?height=' + str(number))['results']['deliver_tx']
                require(len(txs) == len(result) == 1 and result[0]['ResponseBase']['Error'] is None,
                        'unexpected historical transaction')
            blocks.append(dict(height=number, time=header['time'], txs=txs))
        keys = destination / 'keys'
        shutil.copytree(Path(node.home.name) / 'data', keys / 'data')
        keys.chmod(0o700)
        accounts = wallet_set(keys)
        require(node.treasury in accounts, 'no treasury signer')
        for address in sorted(accounts):
            result = subprocess.run([node.keytool, 'rotate', '-home', str(keys), '-insecure-password-stdin', address],
                                    input=node.password + new_key * 2, capture_output=True, timeout=25)
            require(result.returncode == 0, 'could not rotate wallet copy')
        require(wallet_set(keys) == accounts, 'changed wallet inventory')
        if isinstance(sessions, SessionBook):
            saved = dict(sessions.items)
        else:
            saved = {token_hash(k): (v, int(time.time()) + COOKIE_AGE) for k, v in sessions.items()}
        evidence = snapshot(node, folder, accounts)
        require(end == height(), 'source changed during migration')
        (destination / 'source.json').write_bytes(encode(dict(folder=folder, treasury=node.treasury,
                                                             genesis=doc, blocks=blocks, sessions=saved,
                                                             evidence=evidence)))


def prepare(root, folder, key, source, *, pool_fixture=None):
    root = private(root)
    live = root / 'live'
    require(not live.exists() and not live.is_symlink(), 'live ledger already exists')
    record = json.loads((private(source) / 'source.json').read_bytes())
    require(record['folder'] == folder, 'wrong source ledger')
    treasury = record['treasury']
    stage = Path(tempfile.mkdtemp(dir=root, prefix='building-'))
    try:
        (stage / 'writer.lock').touch(mode=0o600)
        shutil.copytree(source / 'keys', stage / 'keys')
        (stage / 'history.json').write_bytes(encode(record['blocks']))
        response = subprocess.run(['portleaf-node', 'init', str(stage / 'chain'), treasury, ROLE[folder]],
                                  input=encode(dict(genesis=record['genesis'], blocks=record['blocks'])),
                                  capture_output=True, timeout=120, check=True)
        (stage / 'genesis.json').write_bytes(response.stdout)
        db = sqlite3.connect(stage / 'ledger.sqlite')
        try:
            with db:
                db.executescript(SCHEMA)
                db.execute('INSERT INTO identity VALUES(?,?,?)', (folder, treasury, seal(key, stage, folder, treasury)))
                for hashed, (value, expiry) in record['sessions'].items():
                    db.execute('INSERT INTO sessions VALUES(?,?,?)', (hashed, encode(value).decode(), expiry))
        finally:
            db.close()
        # Only isolated test tools request a seeded pool. Ordinary journal init and
        # import must not commit a supply choice to an existing or future site.
        require(pool_fixture is None or (folder == 'journal' and pool_fixture in ('v1', 'v2')),
                'invalid development pool fixture')
        # The first boot is the only one allowed to create the disk databases.
        for first in (True, False):
            ledger = Ledger(stage, folder, key, bootstrap=first)
            if folder == 'journal':
                node = JournalNode(ledger=ledger, install=first, leaf=pool_fixture == 'v1',
                                   rewards=pool_fixture == 'v2')
            else:
                node = node_class(folder)(ledger=ledger)
            try:
                actual = snapshot(node, folder, ledger.owners)
                require(actual == record['evidence'], 'restored ledger differs from source')
            finally:
                node.close()
        sync_tree(stage)
        stage.rename(live)
        sync_dir(root)
        return dict(ledger=folder, signers=len(actual['state']), sessions=len(record['sessions']),
                    files=len(actual['files']), proofs=len(actual['proofs']), blocks=len(record['blocks']))
    except BaseException:
        # Only discard the new, incomplete build. Keep the source for a retry.
        if stage.exists():
            shutil.rmtree(stage)
        raise


def sync_dir(path):
    handle = os.open(path, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(handle)
    finally:
        os.close(handle)


def sync_tree(path):
    for root, _, names in os.walk(path, topdown=False):
        for name in names:
            with (Path(root) / name).open('rb') as f:
                os.fsync(f.fileno())
        sync_dir(root)


def fresh(root, folder, key, *, examples=True, pool_fixture=None):
    # Explicitly requested for a NEW installation. Never called by the workers.
    require(not (private(root) / 'live').exists(), 'refusing to replace live data')
    with tempfile.TemporaryDirectory(dir=root, prefix='initial-') as tmp:
        source = Path(tmp) / 'export'
        # Convert the existing single-realm genesis first. Provision the second
        # package only on the new persistent dev chain, before exposing it.
        node = JournalNode(compact=False) if folder == 'journal' else node_class(folder)()
        try:
            if folder == 'realm' and examples:
                for name in ('Studio.webp', 'Orbit.mp4', 'Horizon.webp'):
                    mime = 'video/mp4' if name.endswith('.mp4') else 'image/webp'
                    node.store(node.treasury, name, mime, (ROOT / 'examples' / name).read_bytes())
            time.sleep(.6)
            export_dev(node, {}, folder, source, key)
        finally:
            node.close()
        return prepare(root, folder, key, source, pool_fixture=pool_fixture)


def file_digests(directory):
    checks = {}
    for item in sorted(private(directory).rglob('*')):
        require(not item.is_symlink(), 'unexpected link in snapshot')
        if item.is_file():
            with item.open('rb') as src:
                checks[str(item.relative_to(directory.parent))] = hashlib.file_digest(src, 'sha256').hexdigest()
        else:
            require(item.is_dir(), 'unexpected file type')
    return checks


def add_forum(root, key):
    """Install the compact realm in place, never reissue existing entries."""
    from forum_index import ForumIndex
    backup(root, 'journal', key)
    ledger = Ledger(root/'live', 'journal', key)
    node = JournalNode(ledger=ledger, compact=False)
    try:
        before = snapshot(node, 'journal', ledger.owners)
        node.book = ForumIndex(node, install=True)
        after = snapshot(node, 'journal', ledger.owners)
        if not node.book.compact:
            require(before == after, 'original journal changed')
        count = len(node.book.compact)
    finally:
        node.close()
    result = verify_live(root/'live', 'journal', key)
    require(result['digest'] == hashlib.sha256(encode(after)).hexdigest(),
            'journal changed across restart')
    result['compactPosts'] = count
    backup(root, 'journal', key)
    return result


def leaf_digest(pool, owners):
    return hashlib.sha256(encode(pool.evidence(owners))).hexdigest()


def add_leaf(root, key):
    """Offline, idempotent upgrade. Recheck the old archive before and after a restart."""
    from leaf_node import LeafPool
    backup(root, 'journal', key)
    ledger = Ledger(root/'live', 'journal', key)
    node = JournalNode(ledger=ledger)
    try:
        before = snapshot(node, 'journal', ledger.owners)
        require(ledger.has_leaf or not ledger.has_rewards, 'cannot add v1 after rewards')
        pool = LeafPool(node, install=True)
        expected = leaf_digest(pool, ledger.owners)
        require(before == snapshot(node, 'journal', ledger.owners), 'original journal changed')
    finally:
        node.close()
    result = verify_live(root/'live', 'journal', key)
    require(result['digest'] == hashlib.sha256(encode(before)).hexdigest()
            and result['leafDigest'] == expected, 'journal or LEAF changed across restart')
    backup(root, 'journal', key)
    return result


def verify_live(root, folder, key):
    ledger = Ledger(root, folder, key)
    if folder == 'journal':
        node = JournalNode(ledger=ledger, leaf=ledger.has_leaf, rewards=ledger.has_rewards)
    else:
        node = node_class(folder)(ledger=ledger)
    try:
        data = snapshot(node, folder, ledger.owners)
        result = dict(ledger=folder, signers=len(ledger.owners), files=len(data['files']),
                      proofs=len(data['proofs']), digest=hashlib.sha256(encode(data)).hexdigest())
        if ledger.has_rewards:
            state = node.rewards.state()
            result.update(rewardsDigest=leaf_digest(node.rewards, ledger.owners),
                          rewardsFills=state['swaps'], rewardsThanks=state['tips'])
        if ledger.has_leaf:
            result.update(leafDigest=leaf_digest(node.leaf, ledger.owners), leafSwaps=node.leaf.state()['count'])
        return result
    finally:
        node.close()


def restore(root, folder, key, name):
    """Restore only into an empty slot and prove the copy before making it live."""
    live = private(root) / 'live'
    require(not live.exists() and not live.is_symlink(), 'refusing to overwrite live data')
    require(re.fullmatch(r'[0-9]{20}-[0-9a-f]{24}', name), 'invalid snapshot identifier')
    source = private(private(root / 'snapshots') / name)
    checks = json.loads((source / 'checks.json').read_bytes())
    require(checks and file_digests(source / 'live') == checks, 'damaged snapshot')
    with tempfile.TemporaryDirectory(dir=root, prefix='restore-') as tmp:
        stage = Path(tmp) / 'live'
        shutil.copytree(source / 'live', stage)
        require(file_digests(stage) == checks, 'incomplete copy')
        result = verify_live(stage, folder, key)
        sync_tree(stage)
        stage.rename(live)
        sync_dir(root)
    return result


def backup(root, folder, key):
    """Cold copy only. The worker and gnokey must have closed their databases."""
    root = private(root)
    live = root / 'live'
    store = root / 'snapshots'
    store.mkdir(exist_ok=True, mode=0o700)
    private(store)
    ledger = Ledger(live, folder, key)
    try:
        height = ledger.db.execute('SELECT height FROM tip').fetchone()[0]
        state = hashlib.sha256((live / 'ledger.sqlite').read_bytes()).hexdigest()[:24]
        name = f'{height:020d}-{state}'
        dest = store / name
        if dest.is_dir():
            require(file_digests(dest / 'live') == json.loads((dest / 'checks.json').read_bytes()),
                    'damaged previous snapshot')
            return dict(ledger=folder, backup='unchanged', height=height)
        stage = Path(tempfile.mkdtemp(dir=store, prefix='pending-'))
        try:
            shutil.copytree(live, stage / 'live')
            checks = file_digests(stage / 'live')
            require(checks == file_digests(live), 'backup copy differs from live data')
            (stage / 'checks.json').write_bytes(encode(checks))
            sync_tree(stage)
            stage.rename(dest)
            sync_dir(store)
        except BaseException:
            if stage.exists():
                shutil.rmtree(stage)
            raise
        saved = sorted((d for d in store.iterdir() if d.is_dir() and d.name[:20].isdigit()
                        and (d / 'checks.json').is_file()), key=lambda d: d.stat().st_mtime_ns)
        for old in saved[:-3]:
            shutil.rmtree(old)
        return dict(ledger=folder, backup='saved', height=height)
    finally:
        ledger.close()


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=('init', 'import', 'verify', 'backup', 'restore', 'add-forum', 'add-leaf'))
    parser.add_argument('folder', choices=ROLE)
    parser.add_argument('--snapshot')
    args = parser.parse_args()
    if (args.action == 'restore') != bool(args.snapshot):
        parser.error('Only restore requires --snapshot')
    root = service_directory()
    key = password_from_service()
    if args.action in ('add-forum', 'add-leaf'):
        if args.folder != 'journal':
            parser.error('this upgrade is only for a private journal')
        result = add_forum(root, key) if args.action == 'add-forum' else add_leaf(root, key)
    elif args.action == 'backup':
        result = backup(root, args.folder, key)
    elif args.action == 'init':
        result = fresh(root, args.folder, key)
    elif args.action == 'import':
        result = prepare(root, args.folder, key, root / 'incoming')
    elif args.action == 'restore':
        result = restore(root, args.folder, key, args.snapshot)
    else:
        result = verify_live(root / 'live', args.folder, key)
    print(json.dumps(result))


if __name__ == '__main__':
    main()
