import { fireEvent, render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { jest } from '@jest/globals';
import CoverageGap from '../CoverageGap';

const rule = { active: true, minStationDensity: 3, desertBonusMultiplier: 1.5, baselineMultiplier: 1 };
const cells = [
  { stationCount: 0 },
  { stationCount: 2, rewardMultiplier: 1.5 },
  { stationCount: 8, rewardMultiplier: 1 },
];
const button = (name) => screen.getByRole('button', { name });
const add = () => fireEvent.click(button('Add a station'));
const current = () => screen.getByText('Registered').parentElement;
const projected = () => screen.getByText('With one more').parentElement;

it('shows no current multiplier on an empty tile, includes the addition, and reverses the preview', () => {
  render(<CoverageGap cells={cells} rule={rule} />);
  expect(current()).toHaveTextContent('0 stations');
  expect(current()).toHaveTextContent('None yet');
  expect(projected()).toHaveTextContent('1 station');
  expect(projected()).toHaveTextContent('1.5×');
  add();
  add();
  add();
  expect(screen.getByRole('status')).toHaveTextContent(/3 stations.*1×/);
  expect(current()).toHaveTextContent('0 stations');
  expect(cells[0].stationCount).toBe(0);
  fireEvent.click(button('Undo'));
  expect(screen.getByRole('status')).toHaveTextContent(/2 stations.*1.5×/);
  fireEvent.click(button('Reset'));
  expect(button('Undo')).toBeDisabled();
  expect(screen.getByText(/does not register/i)).toHaveTextContent(/guarantee payment/i);
});

it('accepts keyboard tile selection and applies strict less than with the supplied threshold', () => {
  render(<CoverageGap cells={cells} rule={rule} />);
  const second = button(/Tile 2, 2 stations/);
  second.focus();
  expect(second).toHaveFocus();
  fireEvent.click(second);
  expect(current()).toHaveTextContent('1.5×');
  expect(projected()).toHaveTextContent('3 stations');
  expect(projected()).toHaveTextContent('1×');
  fireEvent.click(button(/Tile 3, 8 stations/));
  expect(current()).toHaveTextContent('8 stations');
  expect(projected()).toHaveTextContent('9 stations');
});

it('never substitutes a hard-coded rule or overwrites the reported current multiplier', () => {
  const custom = { ...rule, minStationDensity: 4, desertBonusMultiplier: 1.25 };
  const { rerender } = render(<CoverageGap cells={cells.slice(1)} rule={custom} />);
  expect(current()).toHaveTextContent('1.5×');
  expect(projected()).toHaveTextContent('1.25×');
  rerender(<CoverageGap cells={cells} rule={{ ...custom, active: false }} />);
  expect(projected()).toHaveTextContent('1×');
  expect(screen.getByText(/bonus is inactive/i)).toBeVisible();
});

it.each([
  undefined,
  null,
  {},
  { ...rule, desertBonusMultiplier: Infinity },
  { ...rule, minStationDensity: -1 },
  { ...rule, baselineMultiplier: 2 },
])('keeps counts without a valid rule but never offers a bonus (%j)', (bad) => {
  const { container } = render(<CoverageGap cells={[{ stationCount: 0 }]} rule={bad} />);
  expect(projected()).toHaveTextContent('1 station');
  expect(container.textContent).not.toContain('×');
  expect(screen.getByText(/rule unavailable/i)).toBeVisible();
});

it('omits unknown tiles, keeps location and labels private and makes no request on a still', () => {
  const fetch = jest.spyOn(globalThis, 'fetch');
  try {
    const data = [
      null,
      { stationCount: -2 },
      { stationCount: 1, lat: 123.456, lng: 456.789, name: 'DO_NOT_SHOW', rewardMultiplier: null },
    ];
    const { container } = render(<CoverageGap cells={data} rule={rule} />);
    expect(within(screen.getByRole('group', { name: 'Coverage tiles' })).getAllByRole('button')).toHaveLength(1);
    expect(container.innerHTML).not.toMatch(/123\.456|456\.789|DO_NOT_SHOW/);
    expect(current()).toHaveTextContent('Unavailable');
    add();
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
});

it('discards additions when the snapshot changes and never infers empty cells from a failure', () => {
  const { rerender } = render(<CoverageGap cells={cells} rule={rule} />);
  add();
  expect(button('Undo')).toBeEnabled();
  rerender(<CoverageGap cells={[{ stationCount: 1 }]} rule={rule} />);
  expect(button('Undo')).toBeDisabled();
  rerender(<CoverageGap cells={cells} rule={rule} loading />);
  expect(screen.getByRole('status')).toHaveTextContent(/Loading/);
  rerender(<CoverageGap cells={cells} rule={rule} error />);
  expect(screen.getByRole('status')).toHaveTextContent(/unavailable/);
  expect(screen.queryByText('Add a station')).toBeNull();
  rerender(<CoverageGap cells={[]} rule={rule} />);
  expect(screen.queryByText('0 stations')).toBeNull();
});

it('uses a self-contained model with local tile and rotor pivots', () => {
  const bytes = readFileSync('public/scenes/gap/gap.glb');
  const model = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
  expect(model.images).toBeUndefined();
  expect(model.buffers.every((b) => !b.uri)).toBe(true);
  expect(model.nodes.map((n) => n.name)).toEqual(
    expect.arrayContaining(['Tile0', 'Tile8', 'Mast', 'Cups', 'Balloon']),
  );
});

it('compares the registered count with exactly the number added, without jumping ahead one', () => {
  render(<CoverageGap cells={cells} rule={rule} />);
  add();
  expect(screen.getByText('After adding 1').parentElement).toHaveTextContent('1 station1.5×');
  add();
  expect(screen.getByText('After adding 2').parentElement).toHaveTextContent('2 stations1.5×');
  add();
  expect(screen.getByText('After adding 3').parentElement).toHaveTextContent('3 stations1×');
});

it('drops a station onto another tile without also adding one to the selected tile', () => {
  const { container } = render(<CoverageGap cells={cells} rule={rule} />);
  const surface = container.querySelector('canvas');
  surface.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 500 });
  const control = button('Add a station');
  control.setPointerCapture = jest.fn();
  const send = (event, x, y) => {
    const e = new window.MouseEvent(event, { bubbles: true, clientX: x, clientY: y, button: 0 });
    Object.defineProperties(e, { isPrimary: { value: true }, pointerId: { value: 1 } });
    fireEvent(control, e);
  };
  send('pointerdown', 20, 180);
  send('pointermove', 360, 177);
  send('pointerup', 360, 177);
  fireEvent.click(control, { detail: 1 });
  expect(button('Tile 2, 3 stations')).toHaveAttribute('aria-pressed', 'true');
  expect(button('Tile 1, 0 stations')).toBeVisible();
  fireEvent.click(button('Undo'));
  expect(button('Undo')).toBeDisabled();
});
