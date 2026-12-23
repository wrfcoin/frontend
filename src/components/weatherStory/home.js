import { stage } from './engine.js';

export function mount(canvas, options) {
  return stage(canvas, options, ({ find, camera, renderer }) => {
    camera.position.set(6, 10.4, 18);
    camera.lookAt(0, 1.48, 0);
    const rotor = find('rotor'),
      vane = find('vane');
    const clouds = [0, 1, 2].map((i) => find('cloud' + i));
    const rest = clouds.map((g) => g.position.clone());
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    for (const g of [...clouds, rotor, vane]) g.traverse((m) => (m.castShadow = false));
    let step = 0,
      elapsed = 0,
      finished = false;
    function update(s) {
      if (Number.isInteger(s.step) && s.step >= 0 && s.step <= 2) {
        step = s.step;
        elapsed = 0;
        finished = false;
      }
      if (s.theme)
        find('cabin').traverse((m) => {
          if (m.isMesh && /356575|52818a/.test(m.name))
            m.material.emissive.set(s.theme === 'dark' ? 0xffac44 : 0x000000);
        });
    }
    return {
      width: (w) => (w < 520 ? 10.85 : 11.3),
      update,
      draw(dt, time) {
        rotor.rotation.y = time * 2.35 + 0.21 * Math.sin(time * 1.8);
        vane.rotation.y = 0.14 * Math.sin(time * 0.96);
        clouds.forEach((g, i) => {
          g.position.copy(rest[i]);
          g.position.x += 0.28 * Math.sin(0.31 * time + i);
          g.position.y += 0.055 * Math.cos(time * 0.6 + i);
        });
        if (!finished && dt > 0) {
          elapsed += dt;
          if (elapsed >= 6) {
            if (step < 2) {
              step++;
              elapsed = 0;
            } else {
              finished = true;
              elapsed = 6;
            }
          }
          options.onFrame?.(step, elapsed / 6);
        }
      },
    };
  });
}
