import * as T from 'three';
import { stage } from './engine.js';

export function mount(canvas, options) {
  return stage(canvas, options, ({ find, renderer, camera }) => {
    camera.position.set(6, 8.6, 21);
    camera.lookAt(0, 1.54, 0);
    const rotor = find('rotor');
    const vapor = [0, 1, 2].map((i) => find('cloud' + i));
    const display = document.createElement('canvas');
    display.width = 768;
    display.height = 480;
    const g = display.getContext('2d'),
      tex = new T.CanvasTexture(display);
    tex.colorSpace = T.SRGBColorSpace;
    tex.minFilter = T.LinearFilter;
    tex.generateMipmaps = false;
    const monitor = new T.Mesh(new T.PlaneGeometry(3.82, 2.47), new T.MeshBasicMaterial({ map: tex }));
    monitor.name = 'ForecastDisplay';
    monitor.position.set(1.64, 2.075, 1.52);
    find('Terminal').add(monitor);
    const clouds = [
      [-3.7, 1, 2.95, 0.69],
      [3.44, 1, 4.34, 0.67],
      [-0.84, 1.4, 3.65, 0.46],
    ];
    const mint = '#79f1c2',
      gold = '#ffcc69',
      paper = '#fff9e4';
    function text(s, x, y, size, color = paper) {
      g.fillStyle = color;
      g.font = 'bold ' + size + 'px StorySans, sans-serif';
      g.fillText(s, x, y);
    }
    const wave = (u, i) =>
      265 - 124 * u + 42 * Math.sin(6.28 * u + i * 0.21) + 19 * Math.cos(18 * u + i * 0.47) + i * 9;
    function draw(t, playing) {
      g.fillStyle = '#103b42';
      g.fillRect(0, 0, 768, 480);
      for (let j = 0; j < 8; j++) {
        g.fillStyle = '#225158';
        g.fillRect(0, 90 + j * 44, 768, 2);
      }
      for (let j = 0; j < 11; j++) g.fillRect(35 + j * 70, 90, 2, 309);
      text(['WEATHER INPUTS', 'MODEL RUN', 'FORECAST SAVED', '12 HOURS LATER'][step], 32, 58, 34, mint);
      text('DEMO', 615, 58, 32, gold);
      function dot(x, y, r, c) {
        g.fillStyle = c;
        g.beginPath();
        g.arc(x, y, r, 0, 2 * Math.PI);
        g.fill();
      }
      function line(i, c, w, f) {
        g.lineWidth = w;
        g.strokeStyle = c;
        g.beginPath();
        for (let j = 0; j <= 100 * f; j++) {
          const u = j / 100;
          g.lineTo(40 + 682 * u, wave(u, i));
        }
        g.stroke();
      }
      if (step === 0) {
        line(0, mint, 8, 1);
        for (let i = 0; i < 9; i++) {
          const u = i / 8;
          dot(40 + 682 * u, wave(u, 0), 12 + 4 * Math.sin(3 * t - i), gold);
          dot(40 + 682 * u, wave(u, 0), 5, '#11363b');
        }
        text('Past readings + model data', 32, 451, 38);
      } else if (step === 1) {
        for (let i = -5; i <= 5; i++)
          line(i, i === 0 ? gold : mint + 'a8', i === 0 ? 9 : 4, playing ? Math.min(1, 0.2 + phase * 0.34) : 1);
        text('CPU / GPU', 32, 453, 39);
        for (let j = 0; j < 20; j++) {
          g.fillStyle = j % 4 === 0 ? gold : mint;
          g.fillRect(375 + 18 * j, 450, 11, -(18 + 11 * Math.sin(3 * t + j)));
        }
      } else if (step === 2) {
        line(0, mint, 8, 1);
        dot(722, wave(1, 0), 16, gold);
        g.fillStyle = '#103b42';
        g.fillRect(23, 103, 350, 125);
        text('18.4°C', 36, 199, 95, gold);
        text('12-hour forecast', 32, 450, 37);
        g.strokeStyle = mint;
        g.lineWidth = 9;
        g.beginPath();
        g.arc(675, 421, 19, Math.PI, 2 * Math.PI);
        g.stroke();
        g.fillStyle = mint;
        g.fillRect(644, 420, 62, 39);
      } else {
        for (let j = 0; j < 2; j++) {
          const y = 119 + 133 * j,
            c = j ? gold : mint;
          text(j ? 'Observed' : 'Forecast', 32, y + 37, 37);
          text(j ? '18.9°C' : '18.4°C', 504, y + 37, 48, c);
          g.fillStyle = c;
          g.fillRect(32, y + 60, (j ? 662 : 645) * (playing ? Math.min(1, 0.15 + phase * 1.6) : 1), 19);
        }
        text('Absolute error', 32, 445, 38);
        text('0.5°C', 506, 448, 56, paper);
      }
      tex.needsUpdate = true;
    }

    for (const part of [rotor, ...vapor]) part.traverse((n) => (n.castShadow = n.receiveShadow = false));
    renderer.shadowMap.autoUpdate = false;
    let step = 0,
      phase = 0,
      finished = false;

    return {
      width: () => 12.1,
      update(s) {
        if (Number.isInteger(s.step) && s.step >= 0 && s.step < 4) {
          step = s.step;
          phase = 0;
          finished = false;
        }
        if (s.theme)
          find('Cabin').traverse((n) => {
            if (n.isMesh && /356575|52818a/.test(n.name))
              n.material.emissive.set(s.theme === 'dark' ? 0xffac44 : 0);
          });
      },
      draw(dt, t) {
        rotor.rotation.y = t * 2.4;
        clouds.forEach(([x, y, z], i) =>
          vapor[i].position.set(x + 0.27 * Math.sin(0.33 * t + i), z + 0.055 * Math.cos(0.6 * t + i), -y),
        );
        if (!finished && dt > 0) {
          phase += dt;
          if (phase >= 9) {
            if (step === 3) {
              finished = true;
              phase = 9;
            } else {
              step++;
              phase -= 9;
            }
          }
          options.onFrame?.(step, phase / 9, t);
        }
        draw(t, dt > 0);
      },
    };
  });
}
