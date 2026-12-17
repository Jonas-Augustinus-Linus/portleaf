"""Verify the source and deployer of the optional dev journal packages."""
import base64
from pathlib import Path
import re
import tempfile
import tomllib

from port import Problem


def _check(ok):
    if not ok:
        raise Problem('mismatch')


def _file(node, realm, suffix):
    data = (realm+suffix).encode().hex()
    result = node._rpc('/abci_query?path=%22vm%2Fqfile%22&data=0x'+data)['response']['ResponseBase']
    if not suffix and (result.get('Error') or {}).get('@type') == '/vm.InvalidPackageError':
        return None
    _check(result['Error'] is None and result.get('Data'))
    return base64.b64decode(result['Data'], validate=True).decode()


def provision_source(node, section, files, install):
    _check(section in ('forum', 'leaf', 'rewards'))
    realm = 'gno.land/r/demo/portleaf/'+section
    _check(tomllib.loads(files['gnomod.toml'])['module'] == realm)
    names = _file(node, realm, '')
    if names is None:
        # Called only for a disposable node, initial provisioning or explicit
        # offline maintenance. An ordinary service restart cannot install code.
        if not install:
            raise Problem(section+'_upgrade')
        _check(node.folder == 'journal' and node.realm == 'gno.land/r/demo/portleaf/journal')
        _check(re.fullmatch(r'127\.0\.0\.1:[0-9]{1,5}', node.rpc))
        _check(node._rpc('/status')['node_info']['network'] == 'dev')
        with tempfile.TemporaryDirectory(prefix='portleaf-'+section+'-') as tmp:
            for name, content in files.items():
                (Path(tmp)/name).write_text(content, encoding='utf-8')
            node._tx(node.treasury, 'addpkg', ['-pkgpath', realm, '-pkgdir', tmp,
                                               '-max-deposit', '100000000ugnot'])
        names = _file(node, realm, '')
    _check(names and set(names.splitlines()) == set(files))
    for name, content in files.items():
        installed = _file(node, realm, '/'+name)
        if name == 'gnomod.toml':
            manifest = tomllib.loads(installed)
            added = manifest.pop('addpkg', {})
            _check(added.get('creator') == node.treasury and int(added.get('height', 0)) > 0)
            _check(manifest == tomllib.loads(content))
        else:
            _check(installed == content)
