import { useEffect, useRef, useState } from 'react';

const motionQuery = '(prefers-reduced-motion: reduce)';
const loadScene = async (name, signal) => (await import('./loadScene')).loadScene(name, signal);

export function useScene({ name, state, initialStep, load = loadScene, enabled = true, onFrame, onSelect }) {
  const canvas = useRef(null);
  const api = useRef(null);
  const [visible, setVisible] = useState(false);
  const [playing, setPlaying] = useState(
    () => !window.matchMedia?.(motionQuery).matches && !navigator.connection?.saveData,
  );
  const [status, setStatus] = useState('poster');
  const [requested, setRequested] = useState(false);
  const current = useRef({ state, initialStep, onFrame, onSelect });
  useEffect(() => {
    current.current = { state, initialStep, onFrame, onSelect };
  });
  useEffect(() => {
    api.current?.update(state);
  }, [state]);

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
          state: { ...current.current.state, step: current.current.initialStep },
          onFrame: (...args) => current.current.onFrame?.(...args),
          onSelect: (block) => current.current.onSelect?.(block),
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
  }, [requested, name, load]);

  useEffect(() => {
    if (!enabled || !visible || !playing || status === 'still') api.current?.pause();
    else if (status === 'ready') api.current.play();
    else setRequested(true);
  }, [enabled, playing, visible, status]);

  return { canvas, api, playing, setPlaying, visible, status };
}
