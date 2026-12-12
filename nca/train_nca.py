"""Train a Growing Neural Cellular Automaton (NCA) to grow, and regrow, the Purple Hippo.

Based on "Growing Neural Cellular Automata" (Mordvintsev et al., Distill 2020),
the "regenerating" version: a sample pool plus random damage during training.

Every cell holds CHANNELS numbers: RGBA (premultiplied colour + alpha) and hidden
channels the cells use to signal to each other. Every step, every cell:
  1. perceives: its own state plus Sobel x/y gradients of each channel (3 x CHANNELS values)
  2. runs the same tiny network on that: 1x1 conv -> ReLU -> 1x1 conv
  3. adds the result to its state, but only with probability FIRE_RATE (cells aren't in sync)
  4. dies (all zeros) if no cell in its 3x3 neighbourhood has alpha > 0.1

Runs on Colab with the colab CLI (see nca/README.md). Reads /content/hippo-mark.png,
writes /content/out/: nca-hippo.json (weights for the browser), growth.png (a strip
showing growth and regrowth), loss.txt.

Settings can be set before this file runs (the CLI prepends them), e.g. ITERS = 200.
"""
import json
import math
import os
import time

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from PIL import Image

g = globals()
ITERS = g.get("ITERS", 8000)
TARGET_SIZE = g.get("TARGET_SIZE", 40)
PAD = g.get("PAD", 16)
CHANNELS = 16
HIDDEN = 128
FIRE_RATE = 0.5
POOL_SIZE = 1024
BATCH = 8
DAMAGE_N = 3
SEED = 1
IMAGE = g.get("IMAGE", "/content/hippo-mark.png")
OUT = g.get("OUT", "/content/out")

torch.manual_seed(SEED)
np.random.seed(SEED)
dev = "cuda" if torch.cuda.is_available() else "cpu"
print("device:", dev, torch.cuda.get_device_name(0) if dev == "cuda" else "")


def load_target(path):
    img = Image.open(path).convert("RGBA")
    img.thumbnail((TARGET_SIZE, TARGET_SIZE), Image.LANCZOS)
    a = np.zeros((TARGET_SIZE, TARGET_SIZE, 4), np.float32)
    arr = np.asarray(img, np.float32) / 255.0
    oy, ox = (TARGET_SIZE - arr.shape[0]) // 2, (TARGET_SIZE - arr.shape[1]) // 2
    a[oy:oy + arr.shape[0], ox:ox + arr.shape[1]] = arr
    a[..., :3] *= a[..., 3:4]  # premultiply colour by alpha
    a = np.pad(a, ((PAD, PAD), (PAD, PAD), (0, 0)))
    return torch.tensor(a).permute(2, 0, 1)  # 4 x H x W


class CA(nn.Module):
    def __init__(self):
        super().__init__()
        ident = torch.tensor([[0, 0, 0], [0, 1, 0], [0, 0, 0]], dtype=torch.float32)
        sx = torch.tensor([[-1, 0, 1], [-2, 0, 2], [-1, 0, 1]], dtype=torch.float32) / 8
        k = torch.stack([ident, sx, sx.T])  # 3 x 3 x 3: [state, d/dx, d/dy]
        # Depthwise: output channel c*3 + j is filter j applied to channel c.
        self.register_buffer("kernel", k.repeat(CHANNELS, 1, 1)[:, None])
        self.w1 = nn.Conv2d(CHANNELS * 3, HIDDEN, 1)
        self.w2 = nn.Conv2d(HIDDEN, CHANNELS, 1, bias=False)
        nn.init.zeros_(self.w2.weight)  # start by doing nothing

    def alive(self, x):
        return F.max_pool2d(x[:, 3:4], 3, 1, 1) > 0.1

    def forward(self, x):
        pre = self.alive(x)
        y = F.conv2d(x, self.kernel, padding=1, groups=CHANNELS)
        dx = self.w2(F.relu(self.w1(y)))
        fire = (torch.rand(x.shape[0], 1, x.shape[2], x.shape[3], device=x.device) <= FIRE_RATE)
        x = x + dx * fire
        life = pre & self.alive(x)
        return x * life


def seed_state(n, size):
    x = torch.zeros(n, CHANNELS, size, size)
    x[:, 3:, size // 2, size // 2] = 1.0
    return x


def damage(x):
    n, _, h, w = x.shape
    yy, xx = torch.meshgrid(torch.linspace(-1, 1, h), torch.linspace(-1, 1, w), indexing="ij")
    for i in range(n):
        cx, cy = np.random.uniform(-0.5, 0.5, 2)
        r = np.random.uniform(0.1, 0.4)
        mask = ((xx - cx) ** 2 + (yy - cy) ** 2) < r * r
        x[i, :, mask.to(x.device)] = 0
    return x


def to_rgb(x):
    """Premultiplied RGBA on white, for the preview image."""
    rgb, a = x[:3].clamp(0, 1), x[3:4].clamp(0, 1)
    return (1 - a + rgb).clamp(0, 1)


def main():
    os.makedirs(OUT, exist_ok=True)
    target = load_target(IMAGE).to(dev)
    size = target.shape[-1]
    print(f"grid {size}x{size}, target {TARGET_SIZE}px, {ITERS} iterations")

    ca = CA().to(dev)
    opt = torch.optim.Adam(ca.parameters(), lr=2e-3)
    sched = torch.optim.lr_scheduler.MultiStepLR(opt, [2000], 0.1)
    pool = seed_state(POOL_SIZE, size).to(dev)
    losses = []
    t0 = time.time()

    for it in range(1, ITERS + 1):
        idx = torch.randint(0, POOL_SIZE, (BATCH,), device=dev)
        x = pool[idx].clone()
        with torch.no_grad():
            per = ((x[:, :4] - target) ** 2).mean((1, 2, 3))
            order = per.argsort(descending=True)
            x, idx = x[order], idx[order]
            x[:1] = seed_state(1, size).to(dev)  # worst one restarts from a seed
            x[-DAMAGE_N:] = damage(x[-DAMAGE_N:])  # best ones get damaged, to learn to heal

        for _ in range(np.random.randint(64, 97)):
            x = ca(x)
        loss = ((x[:, :4] - target) ** 2).mean()

        opt.zero_grad()
        loss.backward()
        for p in ca.parameters():  # normalised gradients, as in the paper
            if p.grad is not None:
                p.grad /= p.grad.norm() + 1e-8
        opt.step()
        sched.step()

        pool[idx] = x.detach()
        losses.append(loss.item())
        if it % 100 == 0 or it == 1:
            print(f"iter {it:5d}  loss {loss.item():.5f}  log10 {math.log10(loss.item()):.2f}  {time.time() - t0:.0f}s", flush=True)

    export(ca, size)
    preview(ca, size)
    with open(f"{OUT}/loss.txt", "w") as f:
        f.write("\n".join(f"{l:.6f}" for l in losses))
    print("done in", f"{time.time() - t0:.0f}s")


def export(ca, size):
    w1 = ca.w1.weight.detach().cpu()[:, :, 0, 0]  # HIDDEN x 3*CHANNELS
    b1 = ca.w1.bias.detach().cpu()
    w2 = ca.w2.weight.detach().cpu()[:, :, 0, 0]  # CHANNELS x HIDDEN
    r = lambda t: [round(float(v), 6) for v in t.flatten()]
    data = {
        "name": "Purple Hippo",
        "channels": CHANNELS,
        "hidden": HIDDEN,
        "size": size,
        "fireRate": FIRE_RATE,
        "aliveThreshold": 0.1,
        "perception": "for each channel c: [state, sobelX/8, sobelY/8] at index c*3+j; zero padding",
        "w1": r(w1), "b1": r(b1), "w2": r(w2),
    }
    with open(f"{OUT}/nca-hippo.json", "w") as f:
        json.dump(data, f, separators=(",", ":"))
    print("wrote", f"{OUT}/nca-hippo.json")


@torch.no_grad()
def preview(ca, size):
    """Strip: growth at steps 0..250, then damage and regrowth."""
    x = seed_state(1, size).to(dev)
    frames = []
    for step in range(401):
        if step in (0, 20, 50, 100, 250):
            frames.append(to_rgb(x[0]))
        if step == 250:
            x[0, :, :, size // 2:] = 0  # cut the right half off
            frames.append(to_rgb(x[0]))
        if step in (300, 400):
            frames.append(to_rgb(x[0]))
        x = ca(x)
    strip = torch.cat(frames, 2).permute(1, 2, 0).cpu().numpy()
    img = Image.fromarray((strip * 255).astype(np.uint8)).resize((strip.shape[1] * 4, strip.shape[0] * 4), Image.NEAREST)
    img.save(f"{OUT}/growth.png")
    print("wrote", f"{OUT}/growth.png")


main()
