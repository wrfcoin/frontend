import * as T from 'three';
import { stage } from './engine.js';

const ease = (a, b, t) => {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};
export function mount(canvas, options) {
  return stage(canvas, options, ({ find, camera, renderer }) => {
    camera.position.set(1, 7, 21);
    camera.lookAt(0, 1.34, 0);
    const env = find('Envelope'),
      flap = find('Flap'),
      letter = find('Letter'),
      stamp = find('Stamp'),
      seal = find('Seal');
    const rotor = find('rotor'),
      clouds = [0, 1, 2].map((i) => find('cloud' + i));
    // A fixed masthead. Numerical values only ever appear in the accessible result.
    const ink = new T.MeshBasicMaterial({ color: 0x19615f });
    const logo = [
      [-0.56, 0.62],
      [-0.3, -0.06],
      [0, 0.43],
      [0.3, -0.06],
      [0.56, 0.62],
    ];
    for (let i = 1; i < logo.length; i++) {
      const [x, y] = logo[i - 1],
        [u, v] = logo[i];
      const stroke = new T.Mesh(new T.BoxGeometry(Math.hypot(u - x, v - y) + 0.04, 0.107, 0.01), ink);
      stroke.rotation.z = Math.atan2(v - y, u - x);
      stroke.position.set((u + x) / 2, (v + y) / 2, 0.026);
      letter.add(stroke);
    }
    const start = clouds.map((n) => n.position.clone());
    renderer.shadowMap.autoUpdate = false;
    for (const group of [env, rotor, ...clouds])
      group.traverse((n) => {
        n.castShadow = false;
        n.receiveShadow = false;
      });
    let progress = 0.43,
      revealed = false;
    function update(s) {
      if (s.theme)
        find('cabin').traverse((m) => {
          if (m.isMesh && /356575|52818a/.test(m.name)) m.material.emissive.set(s.theme === 'dark' ? 0xffac44 : 0);
        });
      revealed = s.revealed === true;
      if (!revealed) progress = 0.43;
    }
    return {
      update,
      width: (w) => (w < 540 ? 10.7 : 11),
      draw(dt, t) {
        if (revealed) progress = Math.min(1, progress + dt * 0.26);
        const p = progress;
        const close = 1 - ease(0.77, 0.87, p);
        env.rotation.set(-0.11, 0.12, -0.087 + Math.sin(t * 0.73) * 0.021);
        env.position.y = 1.23 + 0.048 * Math.sin(t * 1.6);
        letter.position.y = 0.02 + 1.4 * ease(0.876, 0.995, p);
        flap.position.z = 0.012 + 0.158 * close;
        flap.rotation.x = close * Math.PI;
        // A sealed packet is the only idle state. The stamp lifts after release.
        stamp.visible = revealed && p < 0.57;
        stamp.scale.setScalar(Math.max(0.001, 1 - ease(0.48, 0.57, p)));
        stamp.position.z = 0.38 + 1.45 * ease(0.43, 0.57, p);
        stamp.position.y = -0.14 + 0.4 * ease(0.43, 0.57, p);
        seal.visible = p < 0.769;
        seal.scale.setScalar(Math.max(0.001, 1 - ease(0.729, 0.769, p)));
        rotor.rotation.y = t * 2.2;
        clouds.forEach((n, i) => {
          n.position.x = start[i].x + 0.33 * Math.sin(t * 0.36 + i) + 0.33 * ease(0.4, 0.73, p);
        });
      },
    };
  });
}
