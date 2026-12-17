"""Build one read-only HTML file. No network, signing code or build dependencies."""
import base64
import hashlib
import json
from pathlib import Path

from . import chain, dex, listings, pool_orders

ROOT=Path(__file__).resolve().parents[1]


DASH=ROOT/'dashboard'
TEXT="""language networkLabel mainnet testnet refresh sources loading retry offline delayed updated
    quoteNow pricing expired refreshPrice minOut poolSlippage estimatedOut pay badAmount
    poolDiff wideDifference poolSpot dMarket dSearch dPair dVolume dTotal dBuy dSell dHeld dHow dNoPairs dNew
    dUnknown dSource dPrecision dBounded dAny dList dWatch dInventory
    oHead oPool oRouter oApp oOther oBetter oSelect oNoQuote oSimulated oRisk oAmount oExpires
    liteBounded liteMarket liteAuto liteAbout liteFirst liteSource liteNoHistory liteLive liteCached liteSelect""".split()


def translations(lang):
    labels=json.loads((DASH/'market-lite.json').read_text())[lang]
    for area in ('','exchange-','orders-'):
        labels.update(json.loads((DASH/(area+lang+'.json')).read_text()))
    return {k:labels[k] for k in TEXT}


def js(value):
    return json.dumps(value,ensure_ascii=False,separators=(',',':')).replace('<',r'\u003c')


def sha(content):
    return base64.b64encode(hashlib.sha256(content.encode()).digest()).decode()


def build():
    networks={k:dict(id=v['id'],rpc=v['rpc']) for k,v in chain.NETWORKS.items()}
    config=dict(networks=networks,tokens=dex.TOKENS,limit=listings.LIMIT,depth=listings.DEPTH,
                directory=listings.directory_expression(),thin=listings.directory_expression(False),
                registry=listings.precision_expression('@tokens'),
                dry=pool_orders.route_expression('@src','@dst','@amount','@fees'),
                implementation=pool_orders.IMPLEMENTATION,
                labels={k:translations(k) for k in ('en','ko','de','es','fr')})
    code='const cfg='+js(config)+'\n'+(DASH/'pool-amounts.js').read_text()+'\n'+(DASH/'market-lite.js').read_text()
    css=(DASH/'market-lite.css').read_text()
    html=(DASH/'market-lite.html').read_text()
    origins=' '.join(url for v in networks.values() for url in v['rpc'])
    policy=(f"default-src 'none'; connect-src {origins}; base-uri 'none'; form-action 'none'; "
            f"script-src 'sha256-{sha(code)}'; style-src 'sha256-{sha(css)}'; img-src data:")
    if any(term in code for term in ('DoContract','adena','/vm.m_call','broadcast_tx','</script>','Approve(')):
        raise ValueError('Unexpected capability in read-only client')
    return html.replace('<!--POLICY-->',policy).replace('/*STYLE*/',css).replace('/*MODULE*/',code).encode()
