import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { WrfCard } from '../DesignSystem';

/**
 * The code signing policy SignPath Foundation requires of the projects it signs for
 * (https://signpath.org/terms, "Specify a code signing policy"): the attribution sentence,
 * the team roles and members, and a privacy-policy link. The Downloads page renders it; the
 * home page links to it by name.
 *
 * Only true once SignPath Foundation has accepted the project, so it is behind a build flag:
 * VITE_SHOW_CODE_SIGNING_POLICY, exact "true" only, default off. Off, neither page shows it.
 */
export function isCodeSigningPolicyEnabled(value) {
  return value === 'true';
}

export const CODE_SIGNING_POLICY_ID = 'code-signing-policy';
export const CODE_SIGNING_POLICY_PATH = `/downloads#${CODE_SIGNING_POLICY_ID}`;

export const SIGNING_LINKS = {
  signpathIo: 'https://about.signpath.io',
  signpathFoundation: 'https://signpath.org',
  orgPeople: 'https://github.com/orgs/wrfcoin/people',
  approver: 'https://github.com/tonykoop',
  buildWorkflow: 'https://github.com/wrfcoin/core4/blob/main/.github/workflows/windows-node-build.yml',
  privacy: '/privacy',
};

function Ext({ href, children }) {
  return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
}

export default function CodeSigningPolicy({ enabled = isCodeSigningPolicyEnabled(import.meta.env?.VITE_SHOW_CODE_SIGNING_POLICY) }) {
  const ref = useRef(null);
  // The app scrolls inside .page-content, so a #code-signing-policy link needs a nudge. The cards
  // above grow when the release manifest arrives, so nudge again once the layout has settled.
  useEffect(() => {
    if (typeof window === 'undefined' || window.location.hash !== `#${CODE_SIGNING_POLICY_ID}`) return undefined;
    const scroll = () => ref.current?.scrollIntoView?.({ block: 'start' });
    scroll();
    const timers = [400, 1200].map(ms => setTimeout(scroll, ms));
    return () => timers.forEach(clearTimeout);
  }, []);

  if (!enabled) return null;

  return (
    <div ref={ref} id={CODE_SIGNING_POLICY_ID}>
      <WrfCard
        component="section"
        className="dl-signing"
        data-testid="code-signing-policy"
        aria-labelledby="code-signing-policy-title"
        header={<h2 id="code-signing-policy-title">Code signing policy</h2>}
      >
        <p className="dl-signing-credit" data-testid="code-signing-credit">
          Free code signing provided by <Ext href={SIGNING_LINKS.signpathIo}>SignPath.io</Ext>,
          certificate by <Ext href={SIGNING_LINKS.signpathFoundation}>SignPath Foundation</Ext>.
        </p>
        <p className="dl-secondary">
          What is signed: the Windows node installer and the programs it installs, from the first signed
          preview onward. Earlier previews are unsigned. Every signed file is built from the public source
          in wrfcoin/core4 by the <Ext href={SIGNING_LINKS.buildWorkflow}>Windows node build workflow</Ext> on
          GitHub-hosted runners, and nothing else is signed with this certificate.
        </p>
        <dl className="dl-signing-roles" data-testid="code-signing-roles">
          <div>
            <dt>Committers and reviewers</dt>
            <dd>
              <Ext href={SIGNING_LINKS.orgPeople}>Members of the wrfcoin GitHub organization</Ext>.
              Changes from anyone else are reviewed by a member before they are merged.
            </dd>
          </div>
          <div>
            <dt>Approvers</dt>
            <dd>
              <Ext href={SIGNING_LINKS.approver}>tonykoop</Ext> (project owner). Each signing request is
              approved by hand.
            </dd>
          </div>
        </dl>
        <p className="dl-secondary" data-testid="code-signing-privacy">
          Privacy: the node connects to other testnet nodes over the internet to sync the chain, and shows its
          status page only on your own computer. It sends nothing else unless you turn it on (bonded mode or
          the oracle attester). See the <Link to={SIGNING_LINKS.privacy}>privacy notice</Link>.
        </p>
      </WrfCard>
    </div>
  );
}
