import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { jest } from '@jest/globals';
import WeatherStory from '../WeatherStory';

const original = { matchMedia: window.matchMedia, IntersectionObserver: window.IntersectionObserver };
let visible;
const stages = ['Measure', 'Verify', 'Compare'].map((title) => ({ title, text: title + ' caption' }));

beforeEach(() => {
  window.IntersectionObserver = class {
    constructor(callback) {
      visible = (isIntersecting) => act(() => callback([{ isIntersecting }]));
    }
    observe() {}
    disconnect() {}
  };
  window.matchMedia = () => ({ matches: false });
});
afterEach(() => {
  Object.assign(window, original);
  delete navigator.connection;
});

function setup(load) {
  const instance = { pause: jest.fn(), play: jest.fn(), resize: jest.fn(), update: jest.fn(), dispose: jest.fn() };
  const mount = jest.fn(() => instance);
  const loader = load ?? jest.fn(async () => mount);
  const view = render(<WeatherStory name="home" stages={stages} load={loader} />);
  return { ...view, instance, loader, mount };
}

it.each(['reduced motion', 'save data'])(
  'starts with stills for %s and permits explicit play',
  async (preference) => {
    if (preference === 'save data')
      Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true } });
    else window.matchMedia = () => ({ matches: true });
    const { loader, instance, mount } = setup();
    visible(true);
    expect(loader).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Verify/ }));
    expect(screen.getByRole('button', { name: /Verify/ })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Play animation' }));
    await waitFor(() => expect(instance.play).toHaveBeenCalled());
    expect(mount.mock.calls[0][1].state.step).toBe(1);
  },
);

it('loads only on visibility, pauses outside the page, resumes and releases graphics on exit', async () => {
  const { loader, instance, unmount } = setup();
  expect(loader).not.toHaveBeenCalled();
  visible(true);
  await waitFor(() => expect(instance.play).toHaveBeenCalledTimes(1));
  visible(false);
  expect(instance.pause).toHaveBeenCalled();
  visible(true);
  expect(instance.play).toHaveBeenCalledTimes(2);
  expect(loader).toHaveBeenCalledTimes(1);
  unmount();
  expect(instance.dispose).toHaveBeenCalledTimes(1);
});

it('retains the example and manual controls when graphics cannot load', async () => {
  setup(
    jest.fn(async () => {
      throw new Error('WebGL unavailable');
    }),
  );
  visible(true);
  await screen.findByText(/Still illustration/);
  fireEvent.click(screen.getByRole('button', { name: /Compare/ }));
  expect(screen.getByRole('button', { name: /Compare/ })).toHaveAttribute('aria-pressed', 'true');
  expect(document.querySelector('img')).toHaveAttribute('src', '/scenes/home/poster-desktop-dark.webp');
});
