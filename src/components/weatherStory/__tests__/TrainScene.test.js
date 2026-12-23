/** @jest-environment jsdom */
import { readFileSync } from 'node:fs';
import { jest } from '@jest/globals';
import * as three from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { normalizeBlocks } from '../trainModel';

// Exercise the shipped geometry, ray picking, labels and hinges on a CPU.
// Only the final draw to a GPU is replaced.
class Renderer {
  shadowMap = {};
  setSize() {}
  render(scene, camera) {
    scene.updateMatrixWorld();
    camera.updateMatrixWorld();
  }
  dispose() {}
}
jest.unstable_mockModule('three', () => ({ ...three, WebGLRenderer: Renderer }));
const { mount } = await import('../train');

async function loadModel() {
  const file = readFileSync('public/scenes/train/train.glb');
  const data = new Uint8Array(file.length);
  data.set(file);
  return (await new GLTFLoader().parseAsync(data.buffer, '')).scene;
}
const hash = (n) => n.toString(16).padStart(64, '0');
const row = (height) => ({
  height,
  hash: hash(height),
  previousHash: hash(height - 1),
  transactions: 0,
  producer: 'Sample producer',
  timestamp: 1700000000 + 77 * height,
});
const state = (...values) => ({
  blocks: normalizeBlocks(values.map(row)),
  stale: false,
  open: false,
  selectedHash: null,
});

afterEach(() => jest.restoreAllMocks());

it.each([
  [1100, 390, 0.62],
  [340, 265, 0.39],
])('picks the actual wagon at %i px and folds the selected door', async (width, height, x) => {
  const model = await loadModel();
  const labels = [];
  jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({
    clearRect() {},
    fillText(value) {
      labels.push(value);
    },
  }));
  const canvas = document.createElement('canvas');
  Object.defineProperties(canvas, { clientWidth: { value: width }, clientHeight: { value: height } });
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width, height });
  const onSelect = jest.fn();
  const player = mount(canvas, { model, state: state(7, 8, 9), onSelect });
  const visible = (name) => model.children.filter((n) => n.name === name && n.visible);
  expect(visible('Wagon')).toHaveLength(width === 340 ? 2 : 3);
  expect(visible('Link')).toHaveLength(width === 340 ? 1 : 2);
  expect(labels).toContain('0 transactions');
  expect(labels).toContain('Sample producer');
  const click = () =>
    canvas.dispatchEvent(new window.MouseEvent('click', { clientX: width * x, clientY: height * 0.44 }));
  click();
  expect(onSelect).toHaveBeenCalledWith(hash(9));
  player.update({ ...state(7, 8, 9), open: true, selectedHash: hash(9) });
  const doors = visible('Wagon').map((n) => n.getObjectByName('Door').rotation.x);
  expect(doors.filter((angle) => angle > 1.5)).toHaveLength(1);
  player.update(state(7, 9));
  expect(visible('Link')).toHaveLength(0);
  expect(visible('Wagon')).toHaveLength(2);
  player.update({ ...state(7, 9), stale: true });
  expect(visible('Steam')).toHaveLength(0);
  player.update(state());
  expect(visible('Wagon')).toHaveLength(0);
  expect(visible('Engine')).toHaveLength(0);
  player.dispose();
  click();
  expect(onSelect).toHaveBeenCalledTimes(1);
});
