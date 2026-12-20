/** @jest-environment jsdom */
import React from 'react';
import '@testing-library/jest-dom/jest-globals';
import { render, screen } from '@testing-library/react';
import HardwareExpectations, { HARDWARE_ROWS } from '../HardwareExpectations';

it('lists honest hardware guidance for each WRFCoin component', () => {
  render(<HardwareExpectations />);
  const section = screen.getByTestId('downloads-hardware-guide');
  expect(section).toHaveTextContent('What hardware runs what');
  for (const row of HARDWARE_ROWS) {
    expect(section).toHaveTextContent(row.component);
  }
  expect(section).toHaveTextContent('OOM risk');
});
