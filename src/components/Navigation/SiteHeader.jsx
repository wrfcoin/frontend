import { Suspense, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import lazy from '../../routes/lazyImport';
import { isPublicReadonlyEnabled } from '../../config/contractSurfacePolicy';
import { getPublicNavEntries, groupPublicMenu, isMultiWalletEnabled, isPasskeyWalletEnabled } from '../../config/publicNavigation';
import { NETWORK_LABEL, NETWORK_NAME } from '../../config/network';
import { usePagePosition } from '../../hooks/usePagePosition';
import { useViewportBelow } from '../../hooks/useViewportBelow';
import './SiteFrame.css';

const HeaderWalletChip = lazy(() => import('../wallet/HeaderWalletChip'));

/** The pages named in the header itself. Every page the build serves is in the menu. */
const HEADER_LINKS = ['/map', '/weather/forecast', '/explore'];
const START_PATH = '/onboarding';
const WALLET_PATH = '/wallet';
const PHONE_BELOW = 960;

/** In the header, or in the wallet button's list, which is drawn outside it. */
const inFrame = (header, target) => header.contains(target) || Boolean(target.closest?.('.MuiPopover-root'));


/** 'page' on the page itself, 'true' on a page below it (/explore/block/7 is in Explore). */
function currentOf(path, pathname) {
  if (pathname === path) return 'page';
  return path !== '/' && pathname.startsWith(`${path}/`) ? 'true' : undefined;
}

/**
 * The header of the public website. Its links and its menu come from the menu entries the route policy admits, so
 * nothing is shown that the build does not serve. Operator and full-studio builds keep the desktop frame (StartMenu);
 * App shows one or the other, never both.
 */
export default function SiteHeader({ darkMode, toggleDarkMode }) {
  const { pathname, hash, key } = useLocation();
  const phone = useViewportBelow(PHONE_BELOW);
  const [open, setOpen] = useState(false);
  const header = useRef(null);
  const menuButton = useRef(null);
  const panel = useRef(null);
  const menuId = useId();

  const env = import.meta.env;
  const entries = getPublicNavEntries(
    isPublicReadonlyEnabled(env?.VITE_PUBLIC_READONLY_PATHS),
    isPasskeyWalletEnabled(env?.VITE_ENABLE_PASSKEY_WALLET),
  );
  const entryOf = path => entries.find(entry => entry.path === path);
  const wallet = entryOf(WALLET_PATH);
  const start = entryOf(START_PATH);
  const walletChip = wallet && isMultiWalletEnabled(env?.VITE_ENABLE_PASSKEY_WALLET, env?.VITE_ENABLE_MULTI_WALLET);
  const groups = groupPublicMenu(entries);

  const close = useCallback(() => setOpen(false), []);
  useEffect(close, [key, close]);

  usePagePosition();

  useEffect(() => {
    if (!open) return undefined;
    const onKey = event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      menuButton.current?.focus();
    };
    const onPointer = event => { if (header.current && !inFrame(header.current, event.target)) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointer);
    };
  }, [open]);
  // The menu ends inside the screen wherever the header is: below the testnet notice, or at the top once that is
  // scrolled away or dismissed.
  useLayoutEffect(() => {
    if (!open) return undefined;
    const fit = () => {
      const view = window.visualViewport;
      const bottom = view ? view.offsetTop + view.height : window.innerHeight;
      panel.current.style.maxHeight = `${Math.max(160, bottom - panel.current.getBoundingClientRect().top - 12)}px`;
    };
    fit();
    const targets = [window, window.visualViewport].filter(Boolean);
    targets.forEach(target => { target.addEventListener('resize', fit); target.addEventListener('scroll', fit); });
    return () => targets.forEach(target => { target.removeEventListener('resize', fit); target.removeEventListener('scroll', fit); });
  }, [open]);

  const leftHeader = event => {
    if (open && event.relatedTarget && !inFrame(event.currentTarget, event.relatedTarget)) setOpen(false);
  };

  // Not a plain #main-content link: that would change the address and start the page again.
  const skip = event => {
    event.preventDefault();
    const main = document.getElementById('main-content');
    main?.focus();
    main?.scrollIntoView?.({ block: 'start' });
  };

  const link = (entry, className) => (
    <Link key={entry.path} to={entry.path} className={className} aria-current={currentOf(entry.path, pathname)} onClick={close}>{entry.name}</Link>
  );
  const themeButton = (
    <button type="button" className="site-theme" aria-label="Toggle color theme" onClick={toggleDarkMode}>
      <i className={`bi ${darkMode ? 'bi-sun' : 'bi-moon'}`} aria-hidden="true" />
      {phone && <span>{darkMode ? 'Light theme' : 'Dark theme'}</span>}
    </button>
  );
  const chip = walletChip ? <Suspense fallback={null}><HeaderWalletChip below /></Suspense> : null;

  return (
    <header ref={header} className="site-header" data-tone={darkMode ? 'dark' : 'light'} onBlur={leftHeader}>
      <a className="site-skip" href="#main-content" onClick={skip}>Skip to the page</a>
      <div className="site-header__row">
        <Link className="site-brand" to="/" aria-label={`WRFCoin home, ${NETWORK_NAME}`} onClick={close}>
          <img src="/icons/icon-192x192.png" alt="" width="38" height="38" />
          <span aria-hidden="true">WRFCoin<small>{NETWORK_LABEL}</small></span>
        </Link>
        {!phone && (
          <nav className="site-links" aria-label="Main">
            {HEADER_LINKS.map(entryOf).filter(Boolean).map(entry => link(entry))}
          </nav>
        )}
        <div className="site-actions">
          {start && link(start, 'site-start')}
          {!phone && wallet && (chip ?? link(wallet, 'site-wallet'))}
          {!phone && themeButton}
          <button
            ref={menuButton}
            type="button"
            className="site-menu-button"
            aria-expanded={open}
            aria-controls={menuId}
            onClick={() => setOpen(was => !was)}
          >
            <i className={`bi ${open ? 'bi-x-lg' : 'bi-list'}`} aria-hidden="true" /> Menu
          </button>
        </div>
      </div>
      <div ref={panel} id={menuId} className="site-menu" hidden={!open}>
        {open && (
          <>
            <nav className="site-menu__groups" aria-label="All pages">
              {groups.map((group, index) => (
                <div key={group.name}>
                  <h2 id={`${menuId}-${index}`}>{group.name}</h2>
                  <ul aria-labelledby={`${menuId}-${index}`}>
                    {group.entries.map(entry => (
                      <li key={entry.path}>
                        <Link to={entry.path} data-testid={`site-menu-item-${entry.name}`} aria-current={currentOf(entry.path, pathname)} onClick={close}>
                          <i className={`bi ${entry.icon}`} aria-hidden="true" />{entry.name}
                        </Link>
                      </li>
                    ))}
                  </ul>
                  {phone && index === 0 && chip}
                </div>
              ))}
            </nav>
            {phone && <div className="site-menu__tools">{themeButton}</div>}
          </>
        )}
      </div>
    </header>
  );
}
