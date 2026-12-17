"""Create a standalone, read-only Portleaf market from the local dashboard."""
import argparse
from pathlib import Path
import sys

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from hub.market_file import build


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output',type=Path)
    opts=parser.parse_args()
    opts.output.write_bytes(build())
    print(opts.output,opts.output.stat().st_size,'bytes')
