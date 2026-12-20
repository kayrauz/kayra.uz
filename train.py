from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory

import torch
from safetensors.torch import save_file
from torch.nn.functional import binary_cross_entropy_with_logits

from decoder import BITS, CHECKPOINT, ROUTES, coordinates, decode, network

SOURCE = CHECKPOINT.parent / 'training'
MAX_STEPS = 5000
MIN_MARGIN = 1.0


def train(pages):
    torch.manual_seed(7)
    model = network()
    inputs = coordinates(model, [len(data) for data in pages.values()])
    values = torch.tensor(list(b''.join(pages.values())))
    targets = ((values[:, None] >> torch.arange(BITS)) & 1).float()
    signs = targets * 2 - 1
    optimizer = torch.optim.Adam(model.parameters(), lr=0.003)
    snapshots = {}
    steps = []
    for step in range(MAX_STEPS):
        logits = model(inputs)
        # Avoid fragile near-zero predictions even when every bit already matches.
        if step % 10 == 0 and (logits.detach() * signs).min().item() >= MIN_MARGIN:
            print(f'Converged in {step} steps')
            steps.append(step)
            return {**model.state_dict(), **snapshots}, steps
        if step in (0, 5, 10, 25, 50, 75, 100, 150, 200, 300) or step % 250 == 0:
            steps.append(step)
            for name, parameter in model.named_parameters():
                snapshots[f'history.{step}.{name}'] = parameter.detach().clone()
        if step in (750, 1500, 2500):
            optimizer.param_groups[0]['lr'] *= 0.4
        loss = binary_cross_entropy_with_logits(logits, targets)
        optimizer.zero_grad(set_to_none=True)
        loss.backward()
        optimizer.step()
    raise RuntimeError('Did not converge; existing checkpoint left untouched')


def main():
    torch.set_num_threads(4)
    filenames = {'/': 'index.html', '/model': 'model.html'}
    pages = {route: (SOURCE / filenames.get(route, route[1:])).read_bytes() for route in ROUTES}
    weights, steps = train(pages)
    metadata = {'steps': ','.join(map(str, steps))}
    for route, data in pages.items():
        metadata[route] = str(len(data))
        metadata[route + ':sha256'] = sha256(data).hexdigest()

    with TemporaryDirectory(dir=CHECKPOINT.parent) as tmp:
        candidate = Path(tmp) / CHECKPOINT.name
        save_file(weights, candidate, metadata=metadata)
        decoded, history = decode(candidate)
        if decoded != pages or history[steps[-1]][0] != pages['/']:
            raise RuntimeError('Reconstruction differs from training data')
        candidate.replace(CHECKPOINT)
    print(f'Verified {sum(map(len, pages.values()))} bytes, wrote {CHECKPOINT.name}')


if __name__ == '__main__':
    main()
