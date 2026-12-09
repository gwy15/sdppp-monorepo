"""Build a local CCX with the public panel sources and the matching release host."""
import argparse
import os
from pathlib import Path
import subprocess
import tempfile
from zipfile import ZipFile, ZIP_DEFLATED

from prepare import ROOT, ARCHIVE, check_archive, prepare_services


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    output = parser.parse_args().output.resolve()
    if output.suffix.lower() != '.ccx':
        parser.error('Output must be a .ccx file')
    check_archive()
    prepare_services()
    panel = ROOT / 'packages/sdppp-photoshop'
    tasks = ROOT / 'packages/pptask'
    with tempfile.TemporaryDirectory() as temp:
        stage = Path(temp) / 'plugin'
        with ZipFile(ARCHIVE) as archive:
            archive.extractall(stage)
        subprocess.run([tasks / 'node_modules/.bin/vite', 'build'], cwd=tasks, check=True)
        view = stage / 'webview'
        subprocess.run([panel / 'node_modules/.bin/vite', 'build', '--outDir', view], cwd=panel,
                       env={**os.environ, 'SDPPP_RELEASE_HTML': str(view / 'content.html')}, check=True)
        subprocess.run(['node', ROOT / 'build/public-ps/link-host.mjs', stage / 'sdppp/photoshop.js'], check=True)
        # Only publish the output after every compilation and the ZIP integrity check succeed.
        output.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=output.parent) as output_dir:
            result = Path(output_dir) / output.name
            with ZipFile(result, 'w', ZIP_DEFLATED) as archive:
                for path in sorted(stage.rglob('*')):
                    if path.is_file():
                        archive.write(path, path.relative_to(stage))
            with ZipFile(result) as archive:
                if archive.testzip() is not None:
                    raise ValueError('CCX integrity check failed')
            os.replace(result, output)
    print(output)


if __name__ == '__main__':
    main()
