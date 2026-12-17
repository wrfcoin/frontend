import { IS_MAINNET, NETWORK_LABEL, NETWORK_NAME, OTHER_NETWORK_LABEL, OTHER_NETWORK_URL } from '../../config/network';
import './NetworkSwitch.css';

/**
 * Mainnet/Testnet switch in the taskbar (mainnet launch 2027-01-01). This site serves ONE network;
 * the current one is marked, and the other is a plain link to that network's own site
 * (VITE_OTHER_NETWORK_URL). Nothing signed here can reach the other network: its site has its own
 * relay, and every signature binds this build's chain id and network id.
 */
export default function NetworkSwitch() {
  const current = (
    <span className={`net-switch__item net-switch__item--current net-switch__item--${IS_MAINNET ? 'mainnet' : 'testnet'}`}
      aria-current="true" data-testid="network-current" title={`You are on ${NETWORK_NAME}`}>
      <span className="net-switch__dot" aria-hidden="true" />
      {NETWORK_LABEL}
    </span>
  );
  const other = OTHER_NETWORK_URL ? (
    <a className="net-switch__item net-switch__item--other" href={OTHER_NETWORK_URL}
      data-testid="network-other" title={`Open the WRFCoin ${OTHER_NETWORK_LABEL} site`}
      aria-label={`Switch to ${OTHER_NETWORK_LABEL} (opens the ${OTHER_NETWORK_LABEL} site)`}>
      {OTHER_NETWORK_LABEL}
    </a>
  ) : null;
  // Mainnet first, so the control reads the same on both sites.
  return (
    <nav className="net-switch" aria-label="Network" data-testid="network-switch">
      {IS_MAINNET ? <>{current}{other}</> : <>{other}{current}</>}
    </nav>
  );
}
