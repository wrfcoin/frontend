/**
 * @jest-environment jsdom
 *
 * The public site's header: the pages it names, a menu with every page the route policy admits and no other, and
 * how it behaves with a keyboard, on a phone and on a new page.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@testing-library/jest-dom';
import { isPublicTestnetPath } from '../../../config/contractSurfacePolicy';
import { groupPublicMenu, publicNavEntriesFor } from '../../../config/publicNavigation';

const features = { passkeyWallet: true, multiWallet: true };
await jest.unstable_mockModule('../../../config/features', () => ({ FEATURES: features, default: features }));
const { default: SiteHeader } = await import('../SiteHeader');

const PUBLIC_ENV = { VITE_PUBLIC_READONLY_PATHS: 'true' };
const PASSKEY_ENV = { ...PUBLIC_ENV, VITE_ENABLE_PASSKEY_WALLET: 'true' };
const setWidth = width => { window.innerWidth = width; };
let go;
function Where() {
  const { pathname, hash } = useLocation();
  go = useNavigate();
  return <p data-testid="where">{pathname + hash}</p>;
}
function mount({ env = PUBLIC_ENV, path = '/', width = 1280, toggle = () => {} } = {}) {
  globalThis.__VITE_ENV__ = env;
  setWidth(width);
  window.matchMedia = query => {
    const max = /max-width:\s*([\d.]+)px/.exec(query);
    return { matches: max ? window.innerWidth <= Number(max[1]) : false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
  };
  return render(
    <MemoryRouter initialEntries={[path]}>
      <SiteHeader darkMode={false} toggleDarkMode={toggle} />
      <main id="main-content" tabIndex={-1}><Routes><Route path="*" element={<Where />} /></Routes><button type="button">In the page</button></main>
    </MemoryRouter>,
  );
}
const menuButton = () => screen.getByRole('button', { name: 'Menu' });
const openMenu = () => fireEvent.click(menuButton());
const menuItems = () => screen.queryAllByTestId(/^site-menu-item-/);

beforeEach(() => { window.scrollTo = jest.fn(); });
afterEach(() => { cleanup(); delete globalThis.__VITE_ENV__; });

describe('SiteHeader', () => {
  it('desktop: home mark, Weather map, Forecast, Explore, Get started, Wallet, theme, Menu, in that order', () => {
    mount();
    const header = screen.getByRole('banner');
    const names = [...header.querySelectorAll('a, button')].filter(el => !el.classList.contains('site-skip'))
      .map(el => el.getAttribute('aria-label') || el.textContent.trim());
    expect(names).toEqual(['WRFCoin home, WRFCoin Testnet', 'Weather map', 'Forecast', 'Explore', 'Get started', 'Wallet', 'Toggle color theme', 'Menu']);
    expect(header).toHaveTextContent('Testnet');
  });

  it('phone: home mark, Get started and Menu; the menu starts with the wallet and has the theme switch', () => {
    const toggle = jest.fn();
    mount({ width: 390, env: PASSKEY_ENV, toggle });
    const visible = [...screen.getByRole('banner').querySelectorAll('.site-header__row a, .site-header__row button')]
      .map(el => el.getAttribute('aria-label') || el.textContent.trim());
    expect(visible).toEqual(['WRFCoin home, WRFCoin Testnet', 'Get started', 'Menu']);
    openMenu();
    const actions = [...document.querySelectorAll('.site-menu a, .site-menu button')];
    expect(actions[0]).toHaveAttribute('href', '/wallet');
    expect(actions.at(-1)).toHaveAccessibleName('Toggle color theme');
    fireEvent.click(screen.getByRole('button', { name: 'Toggle color theme' }));
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it.each([['passkey off', PUBLIC_ENV, false], ['passkey on', PASSKEY_ENV, true]])(
    'menu, %s: every menu entry once, each one admitted by the route policy', (_name, env, passkey) => {
      mount({ env });
      expect(menuItems()).toHaveLength(0);
      openMenu();
      const paths = menuItems().map(el => el.getAttribute('href'));
      expect([...paths].sort()).toEqual(publicNavEntriesFor(passkey).map(entry => entry.path).sort());
      for (const path of paths) expect(isPublicTestnetPath(path, false, true, false)).toBe(true);
    });

  it('menu: four named lists, each page in one of them, one line per link', () => {
    mount({ env: PASSKEY_ENV });
    openMenu();
    const lists = within(screen.getByRole('navigation', { name: 'All pages' })).getAllByRole('list');
    expect(lists.map(list => [document.getElementById(list.getAttribute('aria-labelledby')).textContent, [...list.querySelectorAll('a')].map(a => a.textContent)])).toEqual([
      ['Wallet & setup', ['Wallet', 'Passkey wallet', 'Get started', 'Connect a station', 'Downloads']],
      ['Weather', ['Weather map', 'Coverage', 'See forecast', 'Make a forecast']],
      ['Games & results', ['Competition', 'Challenges', 'Duels', 'Forecasters', 'Forecast check', 'Forecast skill', 'Leaderboard']],
      ['Network & site', ['Home', 'Explore', 'Nodes', 'Governance', 'Mainnet', 'Policies']],
    ]);
  });

  it('menu: a page no list names is still shown, and an empty list is not', () => {
    const page = { name: 'New page', path: '/new', icon: 'bi-star', group: 'main', description: '' };
    expect(groupPublicMenu([page]).map(group => [group.name, group.entries.map(entry => entry.path)])).toEqual([['Network & site', ['/new']]]);
  });

  it('menu: ends inside the screen, also below the testnet notice and after scrolling', () => {
    mount({ width: 390 });
    window.innerHeight = 844;
    let top = 107; // notice 43 + header 64
    const rect = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ top }));
    openMenu();
    const menu = document.querySelector('.site-menu');
    expect(menu.style.maxHeight).toBe('725px');
    top = 64;
    fireEvent.scroll(window);
    expect(menu.style.maxHeight).toBe('768px');
    window.innerHeight = 390;
    fireEvent(window, new Event('resize'));
    expect(menu.style.maxHeight).toBe('314px');
    rect.mockRestore();
  });

  it('names no page the build does not serve', () => {
    mount({ env: {} });
    openMenu();
    const hrefs = [...screen.getByRole('banner').querySelectorAll('a:not(.site-skip)')].map(el => el.getAttribute('href'));
    expect(new Set(hrefs)).toEqual(new Set(['/', '/mainnet', '/downloads', '/policies']));
  });

  it('marks where you are, also on a page below a named one', () => {
    mount({ path: '/explore/block/7' });
    const main = within(screen.getByRole('navigation', { name: 'Main' }));
    expect(main.getByText('Explore')).toHaveAttribute('aria-current', 'true');
    expect(main.getByText('Weather map')).not.toHaveAttribute('aria-current');
    act(() => go('/map'));
    expect(main.getByText('Weather map')).toHaveAttribute('aria-current', 'page');
  });

  it('Escape closes the menu and gives the focus back to its button', () => {
    mount();
    openMenu();
    expect(menuButton()).toHaveAttribute('aria-expanded', 'true');
    menuItems()[3].focus();
    fireEvent.keyDown(document.activeElement, { key: 'Escape' });
    expect(menuItems()).toHaveLength(0);
    expect(menuButton()).toHaveAttribute('aria-expanded', 'false');
    expect(menuButton()).toHaveFocus();
  });

  it('closes when a page is chosen, and when the page is pressed or tabbed into', () => {
    mount();
    openMenu();
    fireEvent.click(screen.getByTestId('site-menu-item-Nodes'));
    expect(screen.getByTestId('where')).toHaveTextContent('/nodes');
    expect(menuItems()).toHaveLength(0);
    openMenu();
    fireEvent.mouseDown(screen.getByText('In the page'));
    expect(menuItems()).toHaveLength(0);
    openMenu();
    fireEvent.blur(menuItems()[0], { relatedTarget: screen.getByText('In the page') });
    expect(menuItems()).toHaveLength(0);
  });

  it('a new page starts at its top; Back and a named heading are left alone', () => {
    mount();
    window.scrollTo.mockClear();
    act(() => go('/map'));
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
    window.scrollTo.mockClear();
    act(() => go('/policies#privacy'));
    act(() => go(-1));
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('the skip link moves the focus to the page and keeps the address', () => {
    mount({ path: '/map' });
    fireEvent.click(screen.getByText('Skip to the page'));
    expect(screen.getByRole('main')).toHaveFocus();
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/map$/);
  });

  it('multi-wallet build on a phone: using the wallet button keeps the menu it is in open', async () => {
    mount({ width: 390, env: { ...PASSKEY_ENV, VITE_ENABLE_MULTI_WALLET: 'true' } });
    openMenu();
    expect(document.querySelector('.site-menu a, .site-menu button')).toHaveAttribute('href', '/wallet');
    fireEvent.click(await screen.findByTestId('wallet-chip', {}, { timeout: 20_000 }));
    const row = await screen.findByTestId('wallet-chip-row-phrase');
    fireEvent.blur(menuItems()[0], { relatedTarget: row });
    fireEvent.mouseDown(row);
    expect(menuItems().length).toBeGreaterThan(0);
    fireEvent.click(row);
    expect(screen.getByTestId('where')).toHaveTextContent('/onboarding');
    expect(menuItems()).toHaveLength(0);
  }, 30_000);
});
