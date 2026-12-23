import * as T from 'three';
import { stage } from './engine.js';

// Row-major, from the far edge of the model towards the viewer.
const points = [
  [-0.62, 0.37],
  [0.53, 0.18],
  [0.04, -0.14],
];
export function mount(canvas, options) {
  return stage(canvas, options, ({ find, root, camera, renderer }) => {
    camera.position.set(8, 14, 16);
    camera.lookAt(0, 0.1, 0);
    camera.updateMatrixWorld();
    renderer.shadowMap.autoUpdate = false;
    const balloon = find('Balloon'),
      template = find('Mast');
    balloon.traverse((n) => (n.castShadow = false));
    template.traverse((n) => (n.castShadow = false));
    const tiles = Array.from({ length: 9 }, (_, i) => find('Tile' + i));
    const stations = tiles.map((tile, i) =>
      points.map(([x, z], k) => {
        const obj = i + k === 0 ? template : template.clone();
        tile.add(obj);
        obj.position.set(x, 0, z);
        obj.scale.setScalar(0.88);
        obj.visible = false;
        return { obj, rotor: obj.getObjectByName('Cups'), age: 1 };
      }),
    );
    const border = new T.Group();
    const corners = [
      [-1.27, -1.14],
      [-1.14, -1.27],
      [1.14, -1.27],
      [1.27, -1.14],
      [1.27, 1.14],
      [1.14, 1.27],
      [-1.14, 1.27],
      [-1.27, 1.14],
    ];
    const trim = new T.MeshBasicMaterial({ color: 0xffbd22 });
    corners.forEach(([x, z], i) => {
      const [u, v] = corners[(i + 1) % 8],
        bar = new T.Mesh(new T.BoxGeometry(Math.hypot(u - x, v - z) + 0.035, 0.079, 0.089), trim);
      bar.position.set((x + u) / 2, 0.05, (z + v) / 2);
      bar.rotation.y = -Math.atan2(v - z, u - x);
      border.add(bar);
    });
    root.add(border);
    const ripple = new T.Mesh(
      new T.RingGeometry(0.93, 1, 46),
      new T.MeshBasicMaterial({ color: 0xfffbda, transparent: true, side: T.DoubleSide, depthWrite: false }),
    );
    ripple.rotation.x = -Math.PI / 2;
    root.add(ripple);
    let pulse = 1,
      selected = 4;
    const ray = new T.Raycaster();
    function pick(e) {
      const rect = canvas.getBoundingClientRect();
      ray.setFromCamera(
        new T.Vector2(
          (2 * (e.clientX - rect.left)) / rect.width - 1,
          1 - (2 * (e.clientY - rect.top)) / rect.height,
        ),
        camera,
      );
      const hit = new T.Vector3();
      if (!ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), 0), hit)) return;
      const i = tiles.findIndex(
        (g) => Math.abs(g.position.x - hit.x) <= 1.32 && Math.abs(g.position.z - hit.z) <= 1.32,
      );
      if (i >= 0) options.onSelect?.(i);
    }
    canvas.addEventListener('click', pick);
    return {
      width: () => 12.1,
      update(s, running) {
        if (s.selected !== undefined) border.visible = s.selected !== null;
        if (Number.isInteger(s.selected) && tiles[s.selected]) selected = s.selected;
        border.position.copy(tiles[selected].position);
        if (!Array.isArray(s.counts)) return;
        pulse = 1;
        stations.forEach((row, i) =>
          row.forEach(({ obj }, j) => {
            const visible = Number.isInteger(s.counts[i]) && j < s.counts[i];
            const added = visible && !obj.visible && running;
            obj.visible = visible;
            row[j].age = added ? 0 : 1;
            if (added) {
              pulse = 0;
              ripple.position.copy(tiles[i].position).add(obj.position);
              ripple.position.y = 0.109;
            }
          }),
        );
      },
      draw(dt, t) {
        balloon.position.y = 2.11 + 0.115 * Math.sin(t * 0.9);
        balloon.rotation.z = 0.045 * Math.sin(t * 0.88);
        stations.forEach((row) =>
          row.forEach((m) => {
            if (!m.obj.visible) return;
            m.rotor.rotation.y = t * 3;
            m.age = Math.min(1, m.age + dt * 1.55);
            m.obj.position.y =
              2.45 * Math.pow(Math.max(0, 1 - m.age * 1.65), 2) +
              0.085 * Math.sin(Math.PI * Math.max(0, (m.age - 0.61) / 0.39));
          }),
        );
        pulse = Math.min(1, pulse + dt);
        ripple.visible = pulse > 0.36 && pulse < 1;
        ripple.scale.setScalar(0.12 + Math.max(0, pulse - 0.36) * 1.26);
        ripple.material.opacity = (1 - pulse) * 1.45;
      },
      dispose() {
        canvas.removeEventListener('click', pick);
      },
    };
  });
}
