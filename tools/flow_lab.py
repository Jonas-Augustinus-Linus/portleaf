#!/usr/bin/env python3
"""Offline sensitivity check. Use the same GNOT path on each independently scaled pool."""
import argparse
import csv
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import rewards_rules as rules
from tools.check_storage import check
from tools.compare_caps import model

STEPS = (2, 100, 1_000, 10_000, 50_000, 100_000)


def flow(k, steps=STEPS):
    """Simulate repeated full round trips, including credits and price movement.

    One aggregate trader is assumed to have sufficient test funds. On the
    second leg of each pair, sell all the LEAF, including the latest buy
    credit and any remaining sell credit. No oracle, external liquidity,
    other wallets, network costs, storage locks or wall-clock scheduling.
    """
    check(tuple(steps) == tuple(sorted(set(steps))) and all(i > 0 and not i % 2 for i in steps),
          'expected increasing pairs')
    records = []
    with model(k):
        state = rules.INITIAL
        balance = paid = gross = base = granted = 0
        for pair in range(1, steps[-1]//2+1):
            buy = rules.quote(state, 'swap', 'GNOT', 100_000_000)
            state = rules.quote(buy, 'swap', 'LEAF', balance+buy['output']+buy['reward'])
            balance = state['reward']
            paid += buy['amount'] - state['output']
            sale = state['output']+state['fee']
            gross += buy['amount']+sale
            base += buy['amount']//2000+sale//2000
            granted += buy['reward']+balance
            check(state['credits'] <= base == state['fees'] and state['swaps'] == 2*pair, 'fees')
            check(rules.SEED+granted == state['y']+state['burned']+balance == rules.issued(state['credits']),
                  'issuance or balance')
            check(paid+rules.SEED_GNOT == state['x']+base-base*3//5-state['spent'], 'cash')
            check(paid*state['y'] > state['x']*balance, 'round-trip economics')
            if 2*pair in steps:
                probe = rules.quote(state, 'swap', 'GNOT', 100_000_000)
                records.append(dict(units=k, fills=2*pair, gross=gross, base=base, eligible=state['credits'],
                                    width=rules.WIDTH, minted=granted, burned=state['burned'],
                                    gnotPaidNet=paid, residualLeaf=balance, x=state['x'], y=state['y'],
                                    nextReward=probe['reward'], nextCredit=probe['credit']))
    return records


def simulate():
    return [row for k in (1, 21, 100) for row in flow(k)]


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out', type=Path, help='optional new CSV file, amounts in integer millionths')
    args = p.parse_args()
    records = simulate()
    with args.out.open('x', encoding='utf-8', newline='') if args.out else sys.stdout as fp:
        writer = csv.DictWriter(fp, fieldnames=list(records[0]))
        writer.writeheader()
        writer.writerows(records)
