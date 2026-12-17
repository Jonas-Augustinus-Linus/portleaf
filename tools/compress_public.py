"""Optional, build-time only. Use Node's built-in Brotli for immutable public assets."""
from base64 import b64decode, b64encode
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from gateway import COMPRESSED, STATIC, asset_bytes, market_download

PACK = r"""
const {brotliCompressSync, brotliDecompressSync}=require('node:zlib')
const src=JSON.parse(require('node:fs').readFileSync(0,'utf8'))
const body=src.map(s=>{
  const data=Buffer.from(s,'base64')
  const packed=brotliCompressSync(data)
  if(!brotliDecompressSync(packed).equals(data))throw Error('round trip failed')
  return packed.toString('base64')
})
process.stdout.write(JSON.stringify(body))
"""


def assets():
    # Match the gateway's exact public bytes including compacted dictionaries.
    for path,(file,mime) in STATIC.items():
        if file.is_file() and mime in ('text/css','text/javascript','application/json'):
            content=asset_bytes(path)
            if len(content)>480:
                yield content
    yield market_download()


def main():
    unique={hashlib.sha256(data).hexdigest():data for data in assets()}
    encoded=json.dumps([b64encode(v).decode() for v in unique.values()]).encode()
    result=json.loads(subprocess.check_output(['node','-e',PACK],input=encoded))
    COMPRESSED.mkdir(parents=True,exist_ok=True)
    size=0
    for digest,encoded in zip(unique,result,strict=True):
        data=b64decode(encoded,validate=True)
        size+=len(data)
        with tempfile.NamedTemporaryFile(dir=COMPRESSED,delete=False) as tmp:
            tmp.write(hashlib.sha256(data).digest()+data)
        os.chmod(tmp.name,0o644)
        os.replace(tmp.name,COMPRESSED/digest)
    print(f'{len(unique)} assets, {size} compressed bytes')


if __name__=='__main__':
    main()
