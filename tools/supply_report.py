#!/usr/bin/env python3
"""Create an offline Korean comparison and CSV from verified temporary Gno receipts."""
import argparse
import base64
import csv
from datetime import date
from decimal import Decimal
import hashlib
import json
from pathlib import Path
import re
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from tools.compare_caps import verify
from tools.flow_lab import simulate
from tools.check_storage import check


def data(trials):
    verify(trials)
    rows = []
    for trial in trials:
        tag = 'accelerated' if trial['accelerated'] else str(trial['units'])+'M'
        for proof in trial['proofs']:
            e = proof['entry']
            era, offset = divmod(e['credits'], trial['interval'])
            left = (trial['cap']-trial['initial']) >> era
            issued = trial['cap']-left + offset*(left-left//2)//trial['interval']
            keys = ('id', 'mode', 'asset', 'amount', 'output', 'fee', 'liquidity',
                    'budget', 'burn', 'reward', 'credit', 'fees', 'credits', 'spent', 'burned', 'x', 'y')
            check(re.fullmatch('[a-f0-9]{64}', proof['hash']), 'invalid hash')
            rows.append(dict(trial=tag, cap=trial['cap'], **{k: e[k] for k in keys},
                             issued=issued, supply=issued-e['burned'], gasFee=proof['gasFee'],
                             locked=proof['locked'], gasUsed=proof['gasUsed'], tx=proof['hash']))
    return rows


HEADER = dict(trial='experiment', cap='cap_LEAF', id='receipt', mode='action', asset='input_asset',
              amount='input', output='output', fee='app_fee_TEST_GNOT', liquidity='to_pool_TEST_GNOT',
              budget='buyback_spent_TEST_GNOT', burn='burn_LEAF', reward='reward_LEAF',
              credit='eligible_TEST_GNOT', fees='total_app_fees_TEST_GNOT', credits='total_eligible_TEST_GNOT',
              spent='total_buybacks_TEST_GNOT', burned='total_burns_LEAF', x='pool_TEST_GNOT', y='pool_LEAF',
              issued='cumulative_issuance_LEAF', supply='outstanding_LEAF', gasFee='network_fee_TEST_GNOT',
              locked='storage_deposit_TEST_GNOT', gasUsed='gas_used', tx='transaction_sha256')


def csv_row(row):
    return {k: row[k] if k in ('trial', 'id', 'mode', 'asset', 'gasUsed', 'tx') else
            format(Decimal(row[k])/10**6, '.6f') for k in HEADER}


def build(trials, dest, measured):
    rows = data(trials)
    dest.mkdir(exist_ok=True, parents=True)
    output = dest / 'Portleaf-LEAF-caps.ko.html'
    csvfile = dest / 'Portleaf-LEAF-caps.csv'
    check(not output.exists() and not csvfile.exists(), 'choose a new report destination')
    with csvfile.open('x', newline='', encoding='utf-8') as stream:
        writer = csv.DictWriter(stream, fieldnames=list(HEADER))
        writer.writerow(HEADER)
        writer.writerows(map(csv_row, rows))
    template = Path(__file__).with_name('supply_report.ko.html').read_text(encoding='utf-8')
    inline = json.dumps(rows, ensure_ascii=True, separators=(',', ':')).replace('<', r'\u003c')
    flows = json.dumps(simulate(), separators=(',', ':'))
    text = template.replace('__LEDGER__', inline).replace('__DAY__', measured.isoformat()).replace('__FLOWS__', flows)
    for tag in ('style', 'script'):
        section, = re.findall(f'<{tag}>(.*?)</{tag}>', text, flags=re.DOTALL)
        digest = base64.b64encode(hashlib.sha256(section.encode()).digest()).decode()
        text = text.replace('__'+tag.upper()+'_PIN__', digest)
    with output.open('x', encoding='utf-8') as stream:
        stream.write(text)
    print('Wrote', len(rows), 'rows and', len(text.encode()), 'bytes of offline HTML')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('proofs', type=Path)
    parser.add_argument('destination', type=Path)
    parser.add_argument('--date', type=date.fromisoformat, default=date.today())
    args = parser.parse_args()
    if args.proofs.stat().st_size > 2_000_000:
        parser.error('Oversized evidence bundle')
    build(json.loads(args.proofs.read_bytes()), args.destination, args.date)
