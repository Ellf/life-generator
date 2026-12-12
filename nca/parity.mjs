// Check src/nca.js grows exactly what training grew.
// Usage: node nca/parity.mjs <weights.json> <parity.json>   (parity.json from nca/parity.py)
import { readFileSync } from 'node:fs';
import NCA from '../src/nca.js';

const [weightsPath, parityPath] = process.argv.slice(2);
const weights = JSON.parse(readFileSync(weightsPath, 'utf8'));
const expected = JSON.parse(readFileSync(parityPath, 'utf8'));

const nca = new NCA({ ...weights, fireRate: 1 }); // every cell fires: no randomness
nca.reset();
for (let i = 0; i < expected.steps; i++) nca.step();

let maxDiff = 0;
expected.state.forEach((v, i) => { maxDiff = Math.max(maxDiff, Math.abs(v - nca.state[i])); });
let alpha = 0;
for (let i = 3; i < nca.state.length; i += nca.C) alpha += Math.min(1, Math.max(0, nca.state[i]));

console.log(`after ${expected.steps} steps: max difference ${maxDiff.toExponential(2)}, alpha sum ${alpha.toFixed(3)}`);
if (maxDiff > 1e-3) { console.error('MISMATCH: src/nca.js does not match training'); process.exit(1); }
console.log('OK: browser matches training');
