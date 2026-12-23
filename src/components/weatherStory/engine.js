import * as T from 'three';

// Each mount owns its model. The host loads it once and passes gltf.scene.
export function stage(canvas, options, init) {
  const root = options.model;
  if (!root?.isObject3D) throw new TypeError('Pass an owned glTF scene as options.model');
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 120);
  scene.add(root);
  const sun = new T.DirectionalLight(),
    sky = new T.HemisphereLight(),
    fill = new T.DirectionalLight();
  scene.add(sun, sky, fill);
  sun.position.set(-6, 12, 6);
  fill.position.set(3, 1, -4);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 7, bottom: -7, near: 0.1, far: 46 });
  sun.shadow.mapSize.set(1536, 1536);
  sun.shadow.normalBias = 0.018;
  sun.shadow.bias = -0.00024;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  root.traverse((n) => {
    if (n.isMesh) {
      n.receiveShadow = n.castShadow = true;
      n.material.side = T.DoubleSide;
    }
  });
  const find = (name) => root.getObjectByName(name);
  const contents = init({ root, scene, camera, find, renderer, canvas, options });
  let frame = 0,
    last = 0,
    running = false,
    dead = false,
    time = 0;
  function draw(dt = 0) {
    contents.draw(dt, time);
    renderer.render(scene, camera);
  }
  function update(state = {}) {
    if (dead) return;
    if (state.theme != null) {
      const night = state.theme === 'dark';
      sun.color.set(night ? 0xf6d6a2 : 0xfff1d9);
      sun.intensity = night ? 1.32 : 2.45;
      sky.color.set(night ? 0xabcaff : 0xfffaff);
      sky.groundColor.set(night ? 0x9d91c7 : 0xffe7d9);
      sky.intensity = night ? 1.42 : 1.85;
      fill.color.set(night ? 0x80caff : 0xcceaff);
      fill.intensity = night ? 2.1 : 1.05;
      renderer.shadowMap.needsUpdate = true;
    }
    contents.update(state, running);
    draw();
  }
  function resize() {
    if (dead) return;
    const w = Math.max(1, canvas.clientWidth),
      h = Math.max(1, canvas.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2, 2048 / w);
    renderer.setSize(Math.round(w * dpr), Math.round(h * dpr), false);
    const width = contents.width(w, h),
      height = (width * h) / w;
    Object.assign(camera, { left: -width / 2, right: width / 2, top: height / 2, bottom: -height / 2 });
    camera.updateProjectionMatrix();
    draw();
  }
  function tick(now) {
    if (!running) return;
    const dt = last ? Math.min(0.12, (now - last) / 1000) : 0;
    if (!last || dt >= 1 / 32) {
      last = now;
      time += dt;
      draw(dt);
    }
    if (running) frame = requestAnimationFrame(tick);
  }
  function play() {
    if (!running && !dead) {
      running = true;
      last = 0;
      frame = requestAnimationFrame(tick);
    }
  }
  function pause() {
    running = false;
    cancelAnimationFrame(frame);
  }
  function dispose() {
    if (dead) return;
    dead = true;
    pause();
    contents.dispose?.();
    const owned = new Set();
    scene.traverse((n) => {
      if (n.geometry) owned.add(n.geometry);
      if (n.material)
        for (const m of [n.material].flat()) {
          if (m.map) owned.add(m.map);
          owned.add(m);
        }
    });
    owned.forEach((item) => item.dispose());
    sun.shadow.dispose();
    renderer.dispose();
  }
  update({ theme: 'light', ...options.state });
  resize();
  return { update, play, pause, resize, dispose };
}
