// Imported only after the illustration is visible and motion is enabled.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const modules = {
  home: () => import('./home'),
  useful: () => import('./useful'),
  train: () => import('./train'),
  sealed: () => import('./sealed'),
  gap: () => import('./gap'),
};

export async function loadScene(name, signal) {
  const [response, { mount }] = await Promise.all([
    fetch('/scenes/' + name + '/' + name + '.glb', { signal }),
    modules[name](),
  ]);
  if (!response.ok) throw new Error('Model unavailable');
  const { scene: model } = await new GLTFLoader().parseAsync(await response.arrayBuffer(), '');
  return (canvas, options) => mount(canvas, { ...options, model });
}
