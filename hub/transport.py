"""Small HTTPS client used only with fixed public endpoints. Responses never become markup."""
import json
import socket
import threading
import time
import urllib.error
import urllib.request


class Invalid(ValueError):
    """Malformed input from a client."""


class Unavailable(Exception):
    """Remote data could not be read or was inconsistent."""


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def fetch(url, data=None, *, timeout=7, limit=3*1024*1024):
    try:
        return json.loads(fetch_bytes(url, data, timeout=timeout, limit=limit))
    except (ValueError, RecursionError) as exc:
        raise Unavailable('upstream') from exc


def fetch_bytes(url, data=None, *, timeout=7, limit=3*1024*1024, accept='application/json'):
    # The caller chooses a fixed origin and path. Do not route account data through environment proxies.
    body = json.dumps(data, separators=(',', ':')).encode() if data is not None else None
    if not url.startswith('https://') or len(url)>4096:
        raise Unavailable('origin')
    req = urllib.request.Request(url, body, {'User-Agent':'Portleaf/2', 'Accept':accept,
                                           'Content-Type':'application/json', 'Accept-Encoding':'identity'})
    client = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect)
    try:
        with client.open(req, timeout=timeout) as response:
            if response.status != 200 or response.url != url:
                raise Unavailable('upstream')
            raw = response.read(limit+1)
            if len(raw)>limit:
                raise Unavailable('too_large')
            return raw
    except urllib.error.HTTPError as exc:
        exc.close()
        raise Unavailable('provider') from None
    except (OSError, TimeoutError, ValueError, TypeError, socket.error) as exc:
        raise Unavailable('upstream') from None


class Snapshots:
    """Bounded cache of public snapshots. Stale data is labelled and never used for signing."""
    def __init__(self, clock=time.time):
        self.values = {}
        self.failed_at = {}
        self.locks = {}
        self.guard = threading.Lock()
        self.clock = clock

    def get(self, key, load, fresh=45, stale=360):
        # Call only with an internally enumerated finite key. Accounts and user inputs bypass this cache.
        with self.guard:
            lock = self.locks.setdefault(key, threading.Lock())
        with lock:
            now = self.clock()
            old = self.values.get(key)
            age = now-old[0] if old else None
            if old and 0 <= age < fresh:
                return old[1]
            # Prevent all waiting visitors from hitting the same failed
            # public provider in turn. Never extend a snapshot's maximum age.
            failed = self.failed_at.get(key)
            backoff = min(30, max(1, fresh / 6))
            if failed is not None and 0 <= now-failed < backoff:
                if old and 0 <= age <= stale:
                    return dict(old[1], cachedStale=True)
                raise Unavailable('source')
            try:
                value = load()
                stamp = self.clock()
                response = dict(value, asOf=int(stamp), cachedStale=False)
                self.values[key] = (stamp, response)
                self.failed_at.pop(key, None)
                return response
            except (Unavailable, KeyError, ValueError, TypeError, IndexError, ArithmeticError):
                self.failed_at[key] = self.clock()
                if old and 0 <= self.failed_at[key]-old[0] <= stale:
                    return dict(old[1], cachedStale=True)
                raise Unavailable('source') from None
