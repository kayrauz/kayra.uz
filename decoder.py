from hashlib import sha256
from pathlib import Path

import torch
from safetensors import safe_open
from torch import nn

CHECKPOINT = Path(__file__).with_name('kayra.safetensors')
SOURCE = CHECKPOINT.parent / 'training'
ROUTES = (
    '/', '/style.css', '/name.js', '/favicon.svg', '/robots.txt', '/sitemap.xml',
    '/model', '/model.css', '/model.js', '/renderer.js', '/diagram.js', '/snapshots.js',
)
FREQUENCIES = 256
BITS = 8
HIDDEN = 256
GROUPS = 8


def source_name(route):
    if route == '/':
        return 'index.html'
    if route == '/model':
        return 'model.html'
    return route[1:]


def network():
    model = nn.Sequential(
        nn.Linear(2 * FREQUENCIES + len(ROUTES), HIDDEN), nn.ReLU(),
        nn.Linear(HIDDEN, HIDDEN), nn.ReLU(),
        nn.Linear(HIDDEN, BITS),
    )
    model.register_buffer('frequencies', torch.rand(FREQUENCIES))
    return model


def coordinates(model, lengths):
    # Shared Fourier features encode byte position; the last columns select the URL.
    frequencies = model.frequencies
    routes = torch.eye(len(ROUTES))
    # Give each route a separate interval so matching offsets don't share every feature.
    offset = 0
    rows = []
    for route, length in zip(routes, lengths, strict=True):
        phase = torch.arange(offset, offset + length)[:, None] * (2 * torch.pi * frequencies)
        offset += length
        rows.append(torch.cat((phase.sin(), phase.cos(), route.expand(length, -1)), dim=1))
    return torch.cat(rows)


def as_bytes(logits):
    values = ((logits > 0) << torch.arange(BITS)).sum(dim=1)
    return bytes(values.tolist())


def signal_map(first, second, model):
    # Sum absolute weighted inputs by source group. Count only paths through
    # active ReLUs, and keep the output columns in displayed (MSB-first) order.
    group_size = HIDDEN // GROUPS
    active = (second > 0).float()
    incoming = torch.zeros(len(first), GROUPS, GROUPS)
    for group in range(GROUPS):
        start = group * group_size
        source = slice(start, start + group_size)
        contributions = first[:, source] @ model[2].weight[:, source].abs().T
        incoming[:, group] = (contributions * active).view(-1, GROUPS, group_size).sum(-1)
    weights = model[4].weight.flip(0).abs().view(BITS, GROUPS, group_size)
    outgoing = torch.einsum('ngi,bgi->ngb', second.view(-1, GROUPS, group_size), weights)
    return torch.stack((incoming, outgoing), dim=1)


@torch.inference_mode()
def decode(path=CHECKPOINT):
    model = network()
    pages = {}
    history = {}
    with safe_open(path, framework='pt', device='cpu') as checkpoint:
        meta = checkpoint.metadata()
        lengths = [int(meta[route]) for route in ROUTES]
        steps = [int(step) for step in meta['steps'].split(',')]
        model.load_state_dict({key: checkpoint.get_tensor(key) for key in model.state_dict()})
        inputs = coordinates(model, lengths)
        for route, chunk in zip(ROUTES, model(inputs).split(lengths), strict=True):
            data = as_bytes(chunk)
            if sha256(data).hexdigest() != meta[route + ':sha256']:
                raise ValueError(f'Checkpoint failed byte verification for {route}')
            pages[route] = data

        # Only the homepage is replayed. Keep activations in memory, not on disk.
        home = inputs[:lengths[0]]
        for step in reversed(steps):
            if step != steps[-1]:
                for name, parameter in model.named_parameters():
                    parameter.copy_(checkpoint.get_tensor(f'history.{step}.{name}'))
            first = model[:2](home)
            second = model[2:4](first)
            prediction = as_bytes(model[4](second))
            history[step] = (prediction, first, second, signal_map(first, second, model))
    return pages, history
