// A Neural Cellular Automaton, run with weights trained in Colab (see nca/README.md).
//
// Every cell holds `channels` numbers: RGBA (colour premultiplied by alpha) and hidden
// channels the cells use to signal to each other. Every cell runs the same tiny network,
// seeing only itself and its 8 neighbours. Nothing here knows what a hippo looks like:
// the shape comes from the trained rule.
//
// This must match nca/train_nca.py exactly, or the hippo won't grow.

export default class NCA {
  // `size` can be bigger than the grid it was trained on: the rule only looks at
  // neighbours, so it works on any grid. A bigger one leaves room for more hippos.
  constructor(weights, size = weights.size) {
    this.C = weights.channels;
    this.H = weights.hidden;
    this.size = size;
    this.fireRate = weights.fireRate;
    this.aliveThreshold = weights.aliveThreshold;
    this.w1 = Float32Array.from(weights.w1); // H x 3C
    this.b1 = Float32Array.from(weights.b1); // H
    this.w2 = Float32Array.from(weights.w2); // C x H
    const cells = this.size * this.size;
    this.state = new Float32Array(cells * this.C); // [y][x][channel]
    this.next = new Float32Array(cells * this.C);
    this.pre = new Uint8Array(cells);
    this.perception = new Float32Array(3 * this.C);
    this.hiddenOut = new Float32Array(this.H);
    this.steps = 0;
  }

  reset() {
    this.state.fill(0);
    this.steps = 0;
    this.plantSeed(this.size >> 1, this.size >> 1);
  }

  // A seed is one cell with alpha and every hidden channel set to 1.
  plantSeed(x, y) {
    if (x < 0 || y < 0 || x >= this.size || y >= this.size) return;
    const base = (y * this.size + x) * this.C;
    for (let c = 3; c < this.C; c++) this.state[base + c] = 1;
  }

  // Training only ever saw one hippo in open space. Seeds that grow into another hippo,
  // or into the edge, merge into a blob that never stops, so only plant in clear space.
  // Returns why not, or null if (x, y) is clear.
  seedBlocker(x, y, clearance, edgeMargin) {
    const { size, C, state, aliveThreshold } = this;
    if (x < edgeMargin || y < edgeMargin || x >= size - edgeMargin || y >= size - edgeMargin) return 'too close to the edge';
    const r2 = clearance * clearance;
    for (let yy = Math.max(0, y - clearance); yy <= Math.min(size - 1, y + clearance); yy++) {
      for (let xx = Math.max(0, x - clearance); xx <= Math.min(size - 1, x + clearance); xx++) {
        if ((xx - x) ** 2 + (yy - y) ** 2 <= r2 && state[(yy * size + xx) * C + 3] > aliveThreshold) return 'too close to another hippo';
      }
    }
    return null;
  }

  // Wipe a circle of cells, as if cutting a piece out.
  erase(cx, cy, radius) {
    const { size, C, state } = this;
    const r2 = radius * radius;
    for (let y = Math.max(0, Math.floor(cy - radius)); y <= Math.min(size - 1, Math.ceil(cy + radius)); y++) {
      for (let x = Math.max(0, Math.floor(cx - radius)); x <= Math.min(size - 1, Math.ceil(cx + radius)); x++) {
        if ((x - cx) ** 2 + (y - cy) ** 2 <= r2) state.fill(0, (y * size + x) * C, (y * size + x + 1) * C);
      }
    }
  }

  // Alive = some cell in the 3x3 neighbourhood has alpha above the threshold.
  aliveMask(src, out) {
    const { size, C, aliveThreshold } = this;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let alive = 0;
        for (let dy = -1; dy <= 1 && !alive; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= size) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            if (xx >= 0 && xx < size && src[(yy * size + xx) * C + 3] > aliveThreshold) { alive = 1; break; }
          }
        }
        out[y * size + x] = alive;
      }
    }
  }

  step() {
    const { size, C, H, w1, b1, w2, state, next, pre, perception: p, hiddenOut: h } = this;
    this.aliveMask(state, pre);
    next.set(state);
    const at = (x, y, c) => (x < 0 || y < 0 || x >= size || y >= size) ? 0 : state[(y * size + x) * C + c];

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        // Dead cells are wiped below whatever they compute, so skip them.
        if (!pre[y * size + x] || Math.random() > this.fireRate) continue;

        // Perceive: own state, then Sobel gradients (/8) across and down, per channel.
        for (let c = 0; c < C; c++) {
          const tl = at(x - 1, y - 1, c), t = at(x, y - 1, c), tr = at(x + 1, y - 1, c);
          const l = at(x - 1, y, c), r = at(x + 1, y, c);
          const bl = at(x - 1, y + 1, c), b = at(x, y + 1, c), br = at(x + 1, y + 1, c);
          p[c * 3] = at(x, y, c);
          p[c * 3 + 1] = (tr + 2 * r + br - tl - 2 * l - bl) / 8;
          p[c * 3 + 2] = (bl + 2 * b + br - tl - 2 * t - tr) / 8;
        }

        // Think: hidden = relu(w1 . p + b1)
        const P = 3 * C;
        for (let k = 0; k < H; k++) {
          let sum = b1[k];
          const row = k * P;
          for (let i = 0; i < P; i++) sum += w1[row + i] * p[i];
          h[k] = sum > 0 ? sum : 0;
        }

        // Act: add w2 . hidden to the cell's state.
        const base = (y * size + x) * C;
        for (let c = 0; c < C; c++) {
          let sum = 0;
          const row = c * H;
          for (let k = 0; k < H; k++) sum += w2[row + k] * h[k];
          next[base + c] += sum;
        }
      }
    }

    // A cell survives only if it was alive before and after the update.
    this.aliveMask(next, this.pre2 || (this.pre2 = new Uint8Array(size * size)));
    for (let i = 0; i < size * size; i++) {
      if (!(pre[i] && this.pre2[i])) next.fill(0, i * C, (i + 1) * C);
    }
    this.state = next;
    this.next = state;
    this.steps++;
  }

  // Paint into ImageData. 'colour' shows RGBA over the background; 'hidden' shows
  // hidden channels 4-6 as false colour, so you can see the signalling behind the shape.
  draw(imageData, view, bg) {
    const { size, C, state } = this;
    const d = imageData.data;
    for (let i = 0; i < size * size; i++) {
      const s = i * C;
      const a = Math.min(1, Math.max(0, state[s + 3]));
      let r, g, b;
      if (view === 'hidden') {
        const f = v => 0.5 + 0.5 * Math.tanh(v);
        r = f(state[s + 4]); g = f(state[s + 5]); b = f(state[s + 6]);
        r = bg[0] * (1 - a) + r * a; g = bg[1] * (1 - a) + g * a; b = bg[2] * (1 - a) + b * a;
      } else {
        const clamp = v => Math.min(1, Math.max(0, v));
        r = bg[0] * (1 - a) + clamp(state[s]); g = bg[1] * (1 - a) + clamp(state[s + 1]); b = bg[2] * (1 - a) + clamp(state[s + 2]);
      }
      d[i * 4] = Math.min(255, r * 255);
      d[i * 4 + 1] = Math.min(255, g * 255);
      d[i * 4 + 2] = Math.min(255, b * 255);
      d[i * 4 + 3] = 255;
    }
  }
}
