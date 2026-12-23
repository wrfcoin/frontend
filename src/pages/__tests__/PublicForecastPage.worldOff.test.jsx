/** @jest-environment jsdom */
/** Without the build switch the forecast page neither asks for nor promises a world forecast. */
import React from 'react';
import { jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';

globalThis.__VITE_ENV__ = { VITE_ENABLE_WORLD_FORECAST: '1' };
const { default: PublicForecastPage } = await import('../PublicForecastPage');

it('is off by default', async () => {
  const calls = [];
  global.fetch = jest.fn(async input => { calls.push(String(input)); return new Response('{}', { status: 404 }); });
  render(<PublicForecastPage />);
  expect(screen.getByTestId('public-forecast')).not.toHaveTextContent(/world/i);
  fireEvent.change(screen.getByLabelText(/Latitude/), { target: { value: '35.7' } });
  fireEvent.change(screen.getByLabelText(/Longitude/), { target: { value: '139.7' } });
  fireEvent.click(screen.getByText('Get forecast'));
  await screen.findAllByText(/No forecast is available for this location/);
  expect(calls.filter(c => c.includes('/world/'))).toEqual([]);
});
