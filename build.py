import os
from pathlib import Path
from tempfile import TemporaryDirectory

import torch

from decoder import ROUTES, SOURCE, source_name
from serve import DOWNLOAD, resources

OUTPUT = Path(__file__).with_name('dist')
MAX_FILE_SIZE = 25 * 1024 * 1024
# Search engines fetch this file to confirm who submitted a URL. Keep the key out of the repo.
INDEXNOW_KEY = os.environ.get('INDEXNOW_KEY')
# Keep the edge from rewriting the public mailto link or injecting a decoder script.
HEADERS = f'''/
  Cache-Control: public, max-age=0, must-revalidate, no-transform
/history
  Content-Type: application/json
/activations/*
  Content-Type: application/octet-stream
/signals/*
  Content-Type: application/octet-stream
{DOWNLOAD}
  Content-Type: application/octet-stream
  Content-Disposition: attachment; filename="{DOWNLOAD[1:]}"
'''


def build():
    torch.set_num_threads(2)
    files = resources()
    for route in ROUTES:
        if files[route][1] != (SOURCE / source_name(route)).read_bytes():
            raise ValueError(f'{route} differs from training data. Run python train.py first.')
    with TemporaryDirectory(dir=OUTPUT.parent) as tmp:
        staging = Path(tmp) / 'dist'
        staging.mkdir()
        for route, (_, data) in files.items():
            if route == '/index.html':
                continue
            if len(data) > MAX_FILE_SIZE:
                raise ValueError(f'{route} exceeds the Cloudflare Pages 25 MiB asset limit')
            target = staging / source_name(route)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
        (staging / '_headers').write_text(HEADERS)
        if INDEXNOW_KEY:
            (staging / f'{INDEXNOW_KEY}.txt').write_text(INDEXNOW_KEY)
        # Pages otherwise returns the homepage for missing activation files.
        (staging / '404.html').write_text('<!doctype html><title>Not found</title><a href="/">Kayra Uz</a>')
        if OUTPUT.exists():
            if not (OUTPUT / '_headers').is_file() or not (OUTPUT / DOWNLOAD[1:]).is_file():
                raise FileExistsError(f'Refusing to replace unrecognized {OUTPUT}')
            OUTPUT.rename(Path(tmp) / 'previous')
        staging.rename(OUTPUT)
    print(f'Exported {len(files) - 1} verified resources to {OUTPUT.name}/')


if __name__ == '__main__':
    build()
