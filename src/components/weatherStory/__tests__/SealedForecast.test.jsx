import { act, render, screen } from '@testing-library/react';
import { jest } from '@jest/globals';
import { readFileSync } from 'node:fs';
import SealedForecast from '../SealedForecast';

const deadline = '2027-01-02T12:00:00Z';
const saved = { deadline, forecast: -7.25, unit: '°C', observation: -7.6 };
beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(Date.parse(deadline) - 1000);
});
afterEach(() => jest.useRealTimers());

it('shows identical sealed markup for different predictions, missing data and units, including accessible names and poster URLs', () => {
  const { container, rerender } = render(<SealedForecast {...saved} />);
  const before = container.innerHTML;
  expect(screen.getByRole('status')).toHaveTextContent('Sealed');
  expect(before).not.toMatch(/7\.25|7\.6|°C/);
  rerender(<SealedForecast {...saved} forecast={null} unit="hPa" observation={null} />);
  expect(container.innerHTML).toEqual(before);
  rerender(<SealedForecast {...saved} forecast={1015} unit="hPa" observation={1014} />);
  expect(container.innerHTML).toEqual(before);
});

it('unseals on the deadline, preserves the saved number and displays the measured difference', () => {
  const { container } = render(<SealedForecast {...saved} />);
  act(() => jest.advanceTimersByTime(999));
  expect(container.textContent).not.toContain('-7.25');
  act(() => jest.advanceTimersByTime(1));
  for (const value of ['-7.25 °C', '-7.6 °C', '0.35 °C']) expect(screen.getByText(value)).toBeVisible();
  expect(container.querySelector('img').src).toContain('/open-');
});

it('accepts a real zero and waits for a missing observation instead of scoring it', () => {
  jest.advanceTimersByTime(2000);
  const { rerender } = render(<SealedForecast {...saved} forecast={0} observation={null} />);
  expect(screen.getByText('0 °C')).toBeVisible();
  expect(screen.getByRole('status')).toHaveTextContent(/Waiting for an observation/);
  expect(screen.queryByText(/Absolute difference/)).toBeNull();
  rerender(<SealedForecast {...saved} forecast={1000.25} observation={1000} unit="hPa" />);
  expect(screen.getByText('0.25 hPa')).toBeVisible();
});

it.each(['loading', 'error', 'cancelled'])('hides an already revealed answer when %s overrides it', (flag) => {
  jest.advanceTimersByTime(1000);
  const { container, rerender } = render(<SealedForecast {...saved} />);
  expect(container.textContent).toContain('-7.25');
  rerender(<SealedForecast {...saved} {...{ [flag]: true }} />);
  expect(container.innerHTML).not.toMatch(/7\.25|7\.6|°C/);
  expect(screen.getByRole('status')).toHaveTextContent(
    { loading: /Loading/, error: /unavailable/, cancelled: /cancelled/ }[flag],
  );
});

it.each([null, '', '2027-01-02T08:00:00', '2026-02-31T12:00:00Z', 'bad date', NaN])(
  'fails closed for invalid deadline %p',
  (value) => {
    const { container } = render(<SealedForecast {...saved} deadline={value} />);
    expect(container.innerHTML).not.toMatch(/7\.25|7\.6|°C/);
    expect(screen.getByRole('status')).toHaveTextContent(/unavailable/);
  },
);

it('relocks on a different target and never reveals a withheld value from the prior game', () => {
  const { rerender, container } = render(<SealedForecast {...saved} deadline="2027-01-02T08:00:00+01:00" />);
  expect(container.textContent).toContain('-7.25');
  rerender(<SealedForecast {...saved} forecast={null} />);
  expect(container.innerHTML).not.toMatch(/7\.25|7\.6|°C/);
  act(() => jest.advanceTimersByTime(2000));
  expect(container.innerHTML).not.toMatch(/7\.25|7\.6|°C/);
  expect(screen.getByRole('status')).toHaveTextContent('Waiting for the forecast');
});

it('ships a texture-free self-contained model with moving parts', () => {
  const bytes = readFileSync('public/scenes/sealed/sealed.glb');
  const model = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
  expect(model.images).toBeUndefined();
  expect(model.buffers.every((b) => !b.uri)).toBe(true);
  expect(model.nodes.map((n) => n.name)).toEqual(
    expect.arrayContaining(['Envelope', 'Seal', 'Letter', 'Stamp', 'Flap']),
  );
});

it('does not round a fractional deadline down to disclose a result early', () => {
  render(<SealedForecast {...saved} deadline="2027-01-02T12:00:00.000001Z" />);
  act(() => jest.advanceTimersByTime(1000));
  expect(screen.getByRole('status')).toHaveTextContent('Sealed');
  act(() => jest.advanceTimersByTime(1));
  expect(screen.getByText('-7.25 °C')).toBeVisible();
});

it('has no pre-deadline variation in the 3D state, even with data present', async () => {
  const original = window.IntersectionObserver;
  let options;
  window.IntersectionObserver = class {
    constructor(fn) {
      this.fn = fn;
    }
    observe() {
      this.fn([{ isIntersecting: true }]);
    }
    disconnect() {}
  };
  const load = jest.fn(async () => (canvas, opts) => {
    options = opts;
    return { play: jest.fn(), pause: jest.fn(), dispose: jest.fn(), resize: jest.fn(), update: jest.fn() };
  });
  jest.unstable_mockModule('../loadScene', () => ({ loadScene: load }));
  try {
    await act(async () => {
      render(<SealedForecast {...saved} />);
    });
    expect(options.state).toEqual({ theme: 'dark', revealed: false, step: undefined });
  } finally {
    jest.unstable_unmockModule('../loadScene');
    window.IntersectionObserver = original;
  }
});
