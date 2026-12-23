/** @jest-environment jsdom */
/** The old station set-up wizards are gone: their addresses lead to the page that really connects a station. */
import React from 'react';
import { afterEach, expect, it } from '@jest/globals';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

// /onboarding/* exists only in the full studio build, as before.
Object.assign(globalThis, { __VITE_ENV__: { ...globalThis.__VITE_ENV__, VITE_ENABLE_FULL_STUDIO: 'true' } });
const { default: weatherRoutes } = await import('../weatherRoutes');
afterEach(cleanup);
function Where() { const { pathname, hash } = useLocation(); return <p>{pathname + hash}</p>; }

it.each(['/weather/onboarding', '/onboarding/qr', '/onboarding/auto-detect'])('%s leads to connecting a station', path => {
  render(<MemoryRouter initialEntries={[path]}><Routes>
    {weatherRoutes({ isFeatureEnabled: () => false })}
    <Route path="/onboarding" element={<Where />} />
  </Routes></MemoryRouter>);
  expect(screen.getByText('/onboarding#station')).toBeTruthy();
});
