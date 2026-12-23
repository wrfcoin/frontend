import { Link } from 'react-router-dom';
import { IS_MAINNET } from '../../config/network';
import { PUBLIC_POLICY_LINKS, isStatusPageEnabled } from '../../config/publicNavigation';
import { HELP_GUIDE_URL } from '../../config/community';
import { DISCLAIMER_URL } from '../common/testnetDisclaimerStore';
import NetworkSwitch from '../common/NetworkSwitch';
import './SiteFrame.css';

/** The footer of the public website: help, the four policies, network status where it is served, and which network this is. */
export default function SiteFooter({ darkMode }) {
  const status = isStatusPageEnabled(import.meta.env?.VITE_ENABLE_STATUS_PAGE);
  return (
    <footer className="site-footer" data-tone={darkMode ? 'dark' : 'light'}>
      <div className="site-footer__row">
        <nav aria-label="Help and policies">
          <a href={HELP_GUIDE_URL} target="_blank" rel="noopener noreferrer">Help</a>
          {status && <Link to="/status">Network status</Link>}
          {PUBLIC_POLICY_LINKS.map(entry => <Link key={entry.path} to={entry.path}>{entry.name}</Link>)}
        </nav>
        <NetworkSwitch />
      </div>
      {!IS_MAINNET && (
        <p>
          Testnet WRF has no monetary value, the network may reset, and no mainnet migration is promised.{' '}
          <a href={DISCLAIMER_URL} target="_blank" rel="noopener noreferrer">Testnet disclaimer</a>
        </p>
      )}
    </footer>
  );
}
