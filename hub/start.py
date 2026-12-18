"""Small, script-free entry page with the same language rules as the dashboard."""
from functools import lru_cache
from html import escape
import json
from pathlib import Path
from string import Template

APP = Path(__file__).resolve().parents[1] / 'dashboard'
NAMES = {'en': 'English', 'ko': '한국어', 'de': 'Deutsch', 'fr': 'Français', 'es': 'Español'}
# Public Onyx deployment and activation. Both links open the reader, never a signer.
TRANSACTIONS = (
    '9fa50eccae3d993af7cec7b724b47091485180d26fbd36fcf4af3dd9f421d0b9',
    '211af9d7c5d4ce1d9e0df305e4315c96831157357696056a153ec3fb8e3ebfda',
)


@lru_cache(maxsize=5)
def render(language):
    lang = language if language in NAMES else 'en'
    copy = json.loads((APP / 'start.json').read_text(encoding='utf-8'))[lang]
    links = []
    for code, name in NAMES.items():
        current = ' aria-current="page"' if code == lang else ''
        links.append(f'<a href="/start?lang={code}" lang="{code}" hreflang="{code}"{current}>{name}</a>')
    template = Template((APP / 'start.html').read_text(encoding='utf-8'))
    return template.substitute(
        lang=lang, languages=''.join(links), deploy=TRANSACTIONS[0], enable=TRANSACTIONS[1],
        **{key: escape(text) for key, text in copy.items()},
    ).encode('utf-8')
