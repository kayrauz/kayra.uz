# kayra.uz

My personal website is a neural network. I trained it to predict one byte at a time from a URL and a position in the file. The HTML, CSS, JavaScript and favicon all live in [one checkpoint](kayra.safetensors).

This is a spectacularly inefficient way to serve HTML. To fix a typo, I have to retrain the site.

![The model explorer showing a byte of HTML, the two hidden layers and the eight output bits](explorer.png)

## Run it

Use Python 3.12. The checked-in weights are ready to use on CPU.

```sh
git clone https://github.com/kayrauz/kayra.uz.git
cd kayra.uz
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python serve.py
```

Open [the homepage](http://127.0.0.1:4182/) or [the model explorer](http://127.0.0.1:4182/model). Drag the training slider back to step zero and watch the homepage turn into garbage. Move it forward to see when the last incorrect byte falls into place.

## What the model does

[The decoder](decoder.py) gives each route its own range of positions. It maps each position to sine and cosine features and appends a one-hot route ID. Two hidden layers of 256 neurons feed eight outputs. Each positive output sets one bit.

The server runs inference in batches at startup, checks the SHA-256 digest of every reconstructed file and serves the bytes from memory. It never reads `training/`. Your browser still does the layout.

The checkpoint also holds intermediate weights. The explorer replays those snapshots for the homepage. Each dot in the swarm or grid represents a neuron; its size tracks its activation. The character shapes are a visualization, not a learned layout. The diagram groups neurons in sets of 32 and shows the strongest incoming paths by absolute weighted activity.

## Change a byte

Edit the files in [training/](training/), then run:

```sh
python train.py
python serve.py
```

Stop any running server before restarting it. Training replaces the checkpoint only after the saved model reconstructs every file byte for byte. If the network fails to converge, the previous checkpoint stays in place. Larger sites may need more capacity.

The checkpoint is much larger than the files it memorizes. This is an experiment in representation, not a compression scheme.

## Deploy on Cloudflare Pages

Use Python 3.12, `python build.py` as the build command and `dist` as the output directory. Install `requirements.txt` before building. The build runs the same decoder as the local server and exports the verified routes, including the explorer data and checkpoint download. Cloudflare serves those files without running PyTorch on each request.

To update the site, commit the new checkpoint alongside the edited training files. The build does not retrain the network.

Set `INDEXNOW_KEY` in the build environment to publish the key file that Bing and other [IndexNow](https://www.indexnow.org/documentation) search engines use to verify submitted URLs. The build skips the file when the variable is missing.
