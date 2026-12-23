/**
 * @jest-environment jsdom
 */
// Connecting a station is part of Get started; its wallet provider is tested there (GetStartedPage.test.jsx).
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, expect, it } from '@jest/globals';
import earnRoutes from '../earnRoutes.jsx';

afterEach(cleanup);
function Where() { const { pathname, search, hash } = useLocation(); return <p>{pathname + search + hash}</p>; }

it('mounts exactly /earn and /connect-station', () => {
  expect(React.Children.toArray(earnRoutes().props.children).map(route => route.props.path).sort()).toEqual(['/connect-station', '/earn']);
});

it.each(['/earn', '/connect-station'])('%s leads to the station part of Get started, with its query', path => {
  render(<MemoryRouter initialEntries={[`${path}?a=1`]}><Routes>{earnRoutes()}<Route path="/onboarding" element={<Where />} /></Routes></MemoryRouter>);
  expect(screen.getByText('/onboarding?a=1#station')).toBeTruthy();
});
