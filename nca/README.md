# Grow: a Neural Cellular Automaton

The **Grow** page (`grow.html`) runs a Neural Cellular Automaton (NCA) trained to grow the
Purple Hippo from a single cell, and to regrow it when you cut pieces out.

The Simulator page *evolves* lots of creatures, each with its own brain. Grow is the other way
round: **one** tiny network (about 8,000 weights) is copied into every pixel and *trained*, and
the hippo is what all those copies build together, seeing only their 8 neighbours.

Based on [Growing Neural Cellular Automata](https://distill.pub/2020/growing-ca/)
(Mordvintsev et al., Distill 2020), the "regenerating" version.

## Files

| File | What it is |
| --- | --- |
| `nca/train_nca.py` | Training, in PyTorch. Runs on a Colab GPU. |
| `nca/hippo-mark.png` | The target: the hippo mark from `teachable-expert-v2/public/images/brand/`. |
| `src/nca-hippo.json` | The trained weights the page loads (~150 KB). |
| `src/nca.js` | The same update rule in plain JavaScript. Must match `train_nca.py`. |
| `src/grow.html`, `src/grow.js`, `src/grow.css` | The page. |
| `nca/parity.py`, `nca/parity.mjs` | Check the JS gives the same numbers as training. |
| `nca/growth.png` | A strip from training: growing, then cut in half and regrowing. |

## Retraining (Colab CLI on the Mac mini)

About 30 minutes on a T4 for 8,000 iterations.

```bash
colab new -s nca --gpu T4
colab upload -s nca nca/hippo-mark.png /content/hippo-mark.png
(echo "ITERS = 8000"; cat nca/train_nca.py) | colab exec -s nca
colab exec -s nca -f nca/parity.py
colab download -s nca /content/out/nca-hippo.json src/nca-hippo.json
colab download -s nca /content/out/growth.png nca/growth.png
colab download -s nca /content/out/parity.json /tmp/parity.json
colab stop -s nca
node nca/parity.mjs src/nca-hippo.json /tmp/parity.json
```

To grow something else, upload a different square PNG with a transparent background and
set `IMAGE = "/content/your.png"` in the first line, alongside `ITERS`.

If you change the rule (channels, perception, alive check) change it in both
`train_nca.py` and `src/nca.js`, then run the parity check.
