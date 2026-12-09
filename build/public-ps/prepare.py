"""Materialize the missing services dependency from the pinned public 2.0.1 distribution."""
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]
ARCHIVE = ROOT / 'release-repos/sd-ppp/static/sd-ppp2_PS.zip'
SERVICES = ROOT / 'packages/sdpppx-services'


def check_archive():
    if hashlib.sha256(ARCHIVE.read_bytes()).hexdigest() != '656f62f5ea619e07e5bb66519bcc4f9b4bffc4343a6f528bd1a932716372d786':
        raise ValueError('Expected the original SD-PPP 2.0.1 release from the pinned submodule')


def prepare_services():
    if (SERVICES / '.git').exists():
        return
    with ZipFile(ARCHIVE) as archive:
        app = archive.read('webview/App.js').decode()
    # This contiguous module has three external bindings, all from public pptask.
    start = app.index('let bz=null;')
    end = app.index('HA=!0}const Dc=', start) + len('HA=!0}')
    module = ("import { registerProvider as Tye, registerUploadProvider as Rye, upload as Yj } from '@sdppp/pptask';\n"
              + app[start:end] + '\nexport { SEe as createSDPPPXServices, IEe as registerSDPPPXProvider };\n')
    manifest = {
        'name': '@sdppp/sdpppx-services', 'version': '0.0.0', 'private': True,
        'type': 'module', 'main': './index.js',
        'dependencies': {'@sdppp/pptask': 'workspace:^', '@supabase/supabase-js': '^2.89.0', 'zustand': '^4.5.5'},
        'devDependencies': {'@types/node': '^20.11.25', 'typescript': '~5.8.3', 'vitest': '^1.5.0'},
    }
    SERVICES.mkdir(exist_ok=True)
    for name, data in [('package.json', json.dumps(manifest, indent=2) + '\n'), ('index.js', module)]:
        path = SERVICES / name
        if path.exists() and path.read_text() != data:
            raise ValueError(f'Refusing to overwrite another services implementation at {path}')
        path.write_text(data)


if __name__ == '__main__':
    check_archive()
    prepare_services()
