/** @jest-environment jsdom */
import { jest } from '@jest/globals';
import '@testing-library/jest-dom/jest-globals';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

await jest.unstable_mockModule('../../config/network', () => ({ IS_MAINNET: true }));
const { default: BondYourNode } = await import('../BondYourNode');

test('mainnet guide and status make no promise of node payments', async () => {
  const deploymentId = 'b0'.repeat(32);
  const nodes = [{ deploymentId, alias: 'node-1a2b3c4d', earnedTotal: '0', lastPayout: null }];
  const previous = globalThis.fetch;
  try {
    globalThis.fetch = jest.fn(async () => ({
      ok: true, status: 200, headers: { get: () => null }, json: async () => ({ admissions: [] }),
    }));
    render(<MemoryRouter><BondYourNode bonded={{ status: 'ok', epoch: 11, nodes }} /></MemoryRouter>);
    const guide = screen.getByTestId('bond-your-node');
    expect(guide).not.toHaveTextContent(/is paid for an epoch|wallet that will be paid|Ask for a bond grant/);
    expect(guide).toHaveTextContent('Node service payments are not enabled at launch');
    fireEvent.change(screen.getByLabelText('Check your node'), { target: { value: 'node-1a2b3c4d' } });
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    const verdict = await screen.findByTestId('bond-verdict');
    expect(verdict).toHaveTextContent('Bonded');
    expect(verdict).toHaveTextContent('Node service payments are not enabled at launch');
    expect(verdict).not.toHaveTextContent('is paid for an epoch');
  } finally {
    globalThis.fetch = previous;
  }
});
