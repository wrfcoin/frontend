import { useEffect, useRef, useState } from 'react';
import { useIsDarkTheme } from '../../theme/ThemeProvider';
import './story.css';

const motionQuery = '(prefers-reduced-motion: reduce)';
const loadScene = async (name, signal) => (await import('./loadScene')).loadScene(name, signal);

function Illustration({ home, step }) {
  const paths = home
    ? ['M383 256Q488 144 555 195', 'M383 256L188 215 311 110 451 76 555 195', 'M383 256Q488 144 555 195']
    : ['M228 218Q267 132 330 183', '', '', 'M228 218Q267 132 330 183'];
  return (
    <svg aria-hidden="true" className="ws-overlay" viewBox={home ? '0 0 720 600' : '0 0 755 500'}>
      <path
        d={
          home
            ? 'M138 155q8-3 14 4 4-10 13-11M185 119q7-2 11 4 5-7 11-7M137 125q6-1 9 3 1-6 8-8'
            : 'M69 122q10-1 14 6 4-9 14-10M111 99q7-2 11 4 5-7 11-7M80 88q6-1 9 3 1-6 8-8'
        }
      />
      {paths[step] && <path d={paths[step]} strokeDasharray="5 6" />}
      {home &&
        step === 1 &&
        [
          [188, 215],
          [311, 110],
          [451, 76],
        ].map(([x, y]) => (
          <g key={x} transform={'translate(' + x + ' ' + y + ')'} stroke="#006e63">
            <circle r="17" fill="#fffffa" />
            <path d="m-7 0 5 5 9-10" />
          </g>
        ))}
    </svg>
  );
}

function useMotion(load, name, length, theme) {
  const canvas = useRef(null);
  const api = useRef(null);
  const root = useRef(null);
  const [step, setStep] = useState(0);
  const [visible, setVisible] = useState(false);
  const [playing, setPlaying] = useState(
    () => !window.matchMedia?.(motionQuery).matches && !navigator.connection?.saveData,
  );
  const [status, setStatus] = useState('poster');
  const [requested, setRequested] = useState(false);
  const current = useRef({ step, theme });
  const finished = useRef(false);

  useEffect(() => {
    current.current = { step, theme };
    api.current?.update({ theme });
  }, [theme, step]);

  useEffect(() => {
    if (typeof IntersectionObserver !== 'function') {
      setStatus('still');
      setPlaying(false);
      return undefined;
    }
    const media = window.matchMedia?.(motionQuery);
    const save = () => {
      if (media?.matches || navigator.connection?.saveData) setPlaying(false);
    };
    let inView = false;
    const sync = () => setVisible(inView && !document.hidden);
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      sync();
    });
    observer.observe(canvas.current);
    media?.addEventListener?.('change', save);
    navigator.connection?.addEventListener?.('change', save);
    document.addEventListener('visibilitychange', sync);
    return () => {
      observer.disconnect();
      media?.removeEventListener?.('change', save);
      navigator.connection?.removeEventListener?.('change', save);
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);

  useEffect(() => {
    if (!requested) return undefined;
    const controller = new window.AbortController();
    const node = canvas.current;
    const fail = () => {
      setStatus('still');
      setPlaying(false);
    };
    const resize = () => api.current?.resize();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
    node.addEventListener('webglcontextlost', fail);
    window.addEventListener('resize', resize);
    load(name, controller.signal)
      .then((mount) => {
        if (controller.signal.aborted) return;
        api.current = mount(node, {
          state: current.current,
          onFrame(index, progress) {
            setStep(index);
            root.current?.style.setProperty('--story-progress', progress * 100 + '%');
            if (index === length - 1 && progress === 1) {
              finished.current = true;
              setPlaying(false);
            }
          },
        });
        observer?.observe(node);
        setStatus('ready');
      })
      .catch(() => {
        if (!controller.signal.aborted) fail();
      });
    return () => {
      controller.abort();
      node.removeEventListener('webglcontextlost', fail);
      window.removeEventListener('resize', resize);
      observer?.disconnect();
      api.current?.dispose();
      api.current = null;
    };
  }, [requested, name, length, load]);

  useEffect(() => {
    if (!visible || !playing || status === 'still') api.current?.pause();
    else if (status === 'ready') api.current.play();
    else setRequested(true);
  }, [playing, visible, status]);

  function select(index) {
    setPlaying(false);
    const next = (index + length) % length;
    finished.current = next === length - 1;
    setStep(next);
    api.current?.update({ step: next });
  }
  function toggle() {
    if (!playing && finished.current) select(0);
    setPlaying(!playing);
  }
  return { root, canvas, step, playing, visible, status, select, toggle };
}

export default function WeatherStory({ name, stages, children, load = loadScene }) {
  const theme = useIsDarkTheme() ? 'dark' : 'light';
  const { root, canvas, step, playing, visible, status, select, toggle } = useMotion(
    load,
    name,
    stages.length,
    theme,
  );
  const home = name === 'home';
  const poster = '/scenes/' + name + '/poster-' + (!home && step ? step + '-' : '');
  const active = stages[step];
  return (
    <div
      ref={root}
      className={'ws ws-' + name}
      data-motion={playing && visible && status === 'ready'}
      data-tone={theme}
    >
      <section className="ws-hero">
        <div className="ws-copy">{children}</div>
        <div className="ws-art" data-ready={status === 'ready'}>
          <div className="ws-sun" />
          <div className="ws-shadow" />
          <picture>
            <source media="(max-width: 800px)" srcSet={poster + 'phone-' + theme + '.webp'} />
            <img src={poster + 'desktop-' + theme + '.webp'} alt="" />
          </picture>
          <canvas ref={canvas} aria-hidden="true" />
          <Illustration home={home} step={step} />
          {home && (
            <>
              <button
                type="button"
                className="ws-station"
                aria-label="Follow the station reading"
                onClick={() => select(step + 1)}
              />
              <button
                type="button"
                className="ws-reading"
                aria-label="18.4 °C · Next step in the example"
                onClick={() => select(step + 1)}
              >
                <small>Example · {active.title}</small>
                <strong>18.4 °C</strong>
                {active.detail}
              </button>
            </>
          )}
        </div>
      </section>
      <section className="ws-story" aria-label="How it works">
        <div className="ws-heading">
          <h2>How it works</h2>
          <div className="ws-controls">
            <span>{status === 'still' ? 'Still illustration' : 'Illustrated example'}</span>
            {!home && (
              <button type="button" aria-label="Previous stage" onClick={() => select(step - 1)}>
                ‹
              </button>
            )}
            {status !== 'still' && (
              <button type="button" onClick={toggle} aria-label={playing ? 'Pause animation' : 'Play animation'}>
                {playing ? 'Ⅱ' : '▶'}
              </button>
            )}
            {!home && (
              <button type="button" aria-label="Next stage" onClick={() => select(step + 1)}>
                ›
              </button>
            )}
          </div>
        </div>
        <div className="ws-steps">
          {stages.map(({ title, text }, i) => (
            <button type="button" key={title} aria-pressed={step === i} onClick={() => select(i)}>
              <span className="ws-num" aria-hidden="true">
                0{i + 1}
              </span>
              <span>
                <strong>{title}</strong>
                {text}
              </span>
            </button>
          ))}
        </div>
        {!home && (
          <div className="ws-comparison">
            <article>
              <h3>
                <span aria-hidden="true">₿</span> Bitcoin
              </h3>
              <b>{active.mining}</b>
              <p>{active.bitcoin}</p>
            </article>
            <article>
              <h3>
                <img src="/icons/icon-192x192.png" alt="" width="28" height="28" /> WRFCoin’s idea
              </h3>
              <b>{active.forecast}</b>
              <p>{active.weather}</p>
            </article>
          </div>
        )}
      </section>
    </div>
  );
}
