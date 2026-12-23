import * as T from 'three';
import { stage } from './engine.js';
import { arrivalCount, hashKey } from './trainModel.js';

const pitch = 4.4;
function panel(parent, door) {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 312;
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  const mesh = new T.Mesh(
    new T.PlaneGeometry(3.27, 1.33),
    new T.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
  );
  mesh.position.set(0, door ? 0.8 : 1.79, door ? 0.064 : 0.901);
  parent.add(mesh);
  return (block, open, status) => {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 768, 312);
    function text(value, y, size, color) {
      ctx.font = 'bold ' + size + 'px Arial,sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = color;
      ctx.fillText(value, 384, y, 740);
    }
    if (open) {
      text('BLOCK  ' + block.height, 68, 57, '#aff2d7');
      text(block.key.slice(0, 7) + '…' + block.key.slice(-6), 143, 65, '#fff6d6');
      const producer = block.producer || 'Producer unavailable';
      text(producer.length > 24 ? producer.slice(0, 12) + '…' + producer.slice(-8) : producer, 211, 42, '#e0fff4');
      text(
        {
          linked: '✓  Previous hash matches',
          gap: 'Gap in history',
          mismatch: 'Different parent',
          unknown: 'Link unconfirmed',
        }[status],
        281,
        47,
        status === 'linked' ? '#98ffce' : '#ffcc72',
      );
    } else {
      text('#' + block.height, 122, 116, '#fff9dc');
      text(
        block.transactions == null
          ? 'Count unavailable'
          : block.transactions + ' transaction' + (block.transactions === 1 ? '' : 's'),
        210,
        62,
        '#ffdc86',
      );
      text(
        block.lateSeconds
          ? block.timestamp.slice(11, 19) + ' UTC · Late'
          : block.timestamp
            ? block.timestamp.slice(11, 19) + ' UTC'
            : 'Time unavailable',
        284,
        54,
        block.lateSeconds ? '#ffac75' : '#e0fff4',
      );
    }
    texture.needsUpdate = true;
  };
}
export function mount(canvas, options) {
  return stage(canvas, options, ({ root, find, camera, renderer }) => {
    const engine = find('Engine'),
      base = find('Wagon'),
      link = find('Link'),
      steam = find('Steam');
    // Only the static scenery casts into the cached shadow map.
    for (const g of [engine, base, link, steam]) g.traverse((n) => (n.castShadow = false));
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    const cars = [base, base.clone(), base.clone()];
    const couplers = [link, link.clone()];
    const smoke = [steam, steam.clone(), steam.clone(), steam.clone(), steam.clone()];
    for (const obj of [...cars, ...couplers, ...smoke]) if (!obj.parent) root.add(obj);
    const slots = cars.map((o) => {
      const door = o.getObjectByName('Door');
      return {
        o,
        door,
        face: panel(door, true),
        back: panel(o, false),
        block: null,
        angle: 0,
        goal: 0,
        x: 0,
        rise: 0,
      };
    });
    let data = [],
      selected = null,
      stale = false,
      small = false,
      open = false,
      active = [],
      idlePulse = 0;
    let renderedWidth = 0;
    function layout(animate) {
      const old = new Map(
        slots.filter((s) => s.block).map((s) => [s.block.key, { x: s.o.position.x, angle: s.angle }]),
      );
      const sel = data.findIndex((b) => b.key === selected);
      const end = sel < 0 ? data.length - 1 : Math.min(data.length - 1, sel + (small ? 0 : 1));
      const count = small ? 2 : 3,
        start = Math.max(0, end - count + 1);
      const view = data.slice(start, end + 1);
      active = [];
      slots.forEach((s, i) => {
        const b = view[i];
        s.block = b || null;
        s.o.visible = !!b;
        if (!b) return;
        active.push(s);
        const prior = old.get(b.key);
        s.x = (small ? -0.9 : 2.2) - (view.length - 1 - i) * pitch;
        s.o.position.x = animate && prior ? prior.x : s.x;
        s.goal = open && selected && b.key === selected ? 1.91 : 0;
        s.angle = animate ? prior?.angle || 0 : s.goal;
        s.rise = animate && !prior && old.size ? 1 : 0;
        s.face(b, false);
        s.back(b, true, b.link);
      });
      couplers.forEach((c, i) => {
        c.visible = !!view[i] && view[i + 1]?.link === 'linked';
        c.position.x = (active[i]?.x || 0) + pitch / 2;
      });
      engine.position.x = small ? 3.5 : 6.6;
      engine.visible = !!view.length;
      idlePulse = animate ? 0.7 : 0;
    }
    function update(state, running) {
      if (!state.blocks) return;
      const animate = running && !state.stale && !stale;
      const arrivals = animate ? arrivalCount(data, state.blocks) : 0;
      stale = state.stale;
      data = state.blocks;
      selected = hashKey(state.selectedHash);
      open = state.open;
      layout(animate);
      if (!arrivals) {
        for (const s of active) {
          s.rise = 0;
          s.o.position.x = s.x;
        }
        idlePulse = 0;
      }
    }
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
      const hit = ray.intersectObjects(
        active.map((s) => s.o),
        true,
      )[0];
      if (!hit) return;
      let obj = hit.object;
      while (obj && obj.parent !== root) obj = obj.parent;
      const s = active.find((v) => v.o === obj);
      if (s) options.onSelect?.(s.block.key);
    }
    canvas.addEventListener('click', pick);
    return {
      width(w, h) {
        small = w < 630;
        const mid = small ? 1.35 : 1.37;
        camera.position.set(0, mid + 6.6, 24);
        camera.lookAt(0, mid, 0);
        if (w !== renderedWidth) {
          layout(false);
          renderedWidth = w;
        }
        return small ? Math.max(8.18, (6.4 * w) / h) : Math.max(18.6, (6.75 * w) / h);
      },
      update,
      draw(dt, t) {
        idlePulse = Math.max(0, idlePulse - dt);
        for (const s of active) {
          const f = 1 - Math.exp(-dt * 8);
          s.o.position.x += (s.x - s.o.position.x) * f;
          s.rise = Math.max(0, s.rise - dt * 1.5);
          s.o.position.y = 3.7 * s.rise * s.rise;
          s.angle += (s.goal - s.angle) * f;
          s.door.rotation.x = s.angle;
        }
        for (let i = 0; i < couplers.length; i++) {
          const c = couplers[i],
            a = active[i],
            b = active[i + 1];
          if (c.visible && a && b) {
            c.position.x = (a.o.position.x + b.o.position.x) / 2;
            const snapped =
              Math.abs(b.o.position.x - a.o.position.x - pitch) < 0.04 && Math.max(a.rise, b.rise) < 0.02;
            c.scale.setScalar(snapped ? 1 + idlePulse * 0.65 : 0);
          }
        }
        smoke.forEach((o, i) => {
          const u = ((stale ? 0 : t) * 0.24 + i / smoke.length) % 1;
          o.visible = engine.visible && !stale;
          o.position.set(engine.position.x + 1.24 - u * u * 3.6, 3.52 + 2.14 * u, 0.07);
          o.scale.setScalar(0.13 + Math.sin(u * Math.PI) * 0.89);
        });
      },
      dispose() {
        canvas.removeEventListener('click', pick);
      },
    };
  });
}
