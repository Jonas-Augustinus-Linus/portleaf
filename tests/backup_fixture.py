"""Run a disposable Drive and gateway. EOF closes this fixture's own chain."""
from contextlib import ExitStack
import os
from pathlib import Path
import sys
import tempfile
import threading

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from gateway import make_gateway
from server import make_server


def main():
    os.umask(0o077)
    os.environ.pop('PORT_ORIGIN', None)
    with ExitStack() as stack:
        def serve(app, cleanup):
            stack.callback(cleanup)
            stack.callback(app.server_close)
            threading.Thread(target=app.serve_forever, daemon=True).start()
            stack.callback(app.shutdown)

        folder = stack.enter_context(tempfile.TemporaryDirectory(prefix='portleaf-copy-'))
        lab = make_server(0, seed=False)
        serve(lab, lab.node.close)
        hub = make_gateway(0, lab.server_port, folder, native_port=1)
        serve(hub, hub.alerts.close)
        print(hub.server_port, flush=True)
        sys.stdin.readline()


if __name__ == '__main__':
    main()
