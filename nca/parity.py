"""Run exported weights with every cell firing, so the result is deterministic.

parity.mjs runs src/nca.js the same way and compares, to prove the browser code
matches training. Reads OUT/nca-hippo.json, writes OUT/parity.json.
"""
import json

import torch
import torch.nn.functional as F

g = globals()
OUT = g.get("OUT", "/content/out")
STEPS = 40

w = json.load(open(f"{OUT}/nca-hippo.json"))
C, H, S = w["channels"], w["hidden"], w["size"]
w1 = torch.tensor(w["w1"]).view(H, 3 * C, 1, 1).double()
b1 = torch.tensor(w["b1"]).double()
w2 = torch.tensor(w["w2"]).view(C, H, 1, 1).double()
ident = torch.tensor([[0, 0, 0], [0, 1, 0], [0, 0, 0]]).double()
sx = torch.tensor([[-1, 0, 1], [-2, 0, 2], [-1, 0, 1]]).double() / 8
kernel = torch.stack([ident, sx, sx.T]).repeat(C, 1, 1)[:, None]
alive = lambda x: F.max_pool2d(x[:, 3:4], 3, 1, 1) > w["aliveThreshold"]

x = torch.zeros(1, C, S, S).double()
x[:, 3:, S // 2, S // 2] = 1
for _ in range(STEPS):
    pre = alive(x)
    y = F.conv2d(x, kernel, padding=1, groups=C)
    x = x + F.conv2d(F.relu(F.conv2d(y, w1, b1)), w2)
    x = x * (pre & alive(x))

json.dump({"steps": STEPS, "state": x[0].permute(1, 2, 0).flatten().tolist()}, open(f"{OUT}/parity.json", "w"))
print("alpha sum", float(x[0, 3].clamp(0, 1).sum()))
