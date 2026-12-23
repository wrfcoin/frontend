import React from 'react';
import { readFileSync } from 'node:fs';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import PublicPolicyPage from '../PublicPolicyPage';
import DeprecatedRedirect from '../../components/common/DeprecatedRedirect';

// What each policy page showed, line by line, when it still had an address of its own (frontend main 112e76e).
const BEFORE: Record<string, string[]> = JSON.parse(readFileSync('src/pages/__fixtures__/policyTexts.testnet.json', 'utf8'));

const HEADINGS: Array<[string, string]> = [
  ['terms', 'Testnet Terms of Use'],
  ['privacy', 'Testnet Privacy Notice'],
  ['api-terms', 'Public API Terms'],
  ['security', 'Security & Vulnerability Disclosure'],
];

let at: ReturnType<typeof useLocation>;
let go: ReturnType<typeof useNavigate>;
function Probe() { at = useLocation(); go = useNavigate(); return null; }

const renderAt = (...entries: string[]) => render(
  <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
    <Probe />
    <Routes>
      <Route path="/policies" element={<PublicPolicyPage />} />
      {HEADINGS.map(([id]) => <Route key={id} path={`/${id}`} element={<DeprecatedRedirect to={`/policies#${id}`} keepQuery />} />)}
      <Route path="/" element={<p>home</p>} />
    </Routes>
  </MemoryRouter>,
);

describe('PublicPolicyPage', () => {
  const scrolled: string[] = [];
  beforeEach(() => {
    scrolled.length = 0;
    HTMLElement.prototype.scrollIntoView = function record(this: HTMLElement) { scrolled.push(this.id); };
  });
  afterEach(() => { delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView; });

  it('has the four policies as headings of one page', () => {
    renderAt('/policies');
    expect(screen.getByRole('heading', { level: 1, name: 'Policies' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 }).map(h => [h.id, h.textContent])).toEqual(HEADINGS);
    expect(scrolled).toEqual([]);
  });

  it.each(HEADINGS)('keeps the %s text, date and reporting steps word for word', (id, title) => {
    renderAt('/policies');
    const part = screen.getByRole('region', { name: title });
    const lines = [...part.querySelectorAll('h2,h3,p,li')].map(e => e.textContent);
    // The first line named the network; it now stands once above all four.
    const before = [...BEFORE[id]];
    // One move: the email action used to end the security policy; it now follows the paragraph on how to report.
    if (id === 'security') before.splice(before.indexOf('How to report') + 2, 0, before.pop()!);
    expect([document.querySelector('.public-policy__eyebrow')?.textContent, ...lines]).toEqual(before);
    expect(lines[1]).toBe('Effective August 16, 2026');
  });

  it.each(HEADINGS)('the old address /%s leads to its heading, with its query, and Back leaves the page', (id, title) => {
    renderAt('/', `/${id}?from=mail`);
    expect(`${at.pathname}${at.search}${at.hash}`).toBe(`/policies?from=mail#${id}`);
    expect(scrolled).toEqual([id]);
    expect(screen.getByRole('heading', { level: 2, name: title })).toHaveFocus();
    act(() => go(-1));
    expect(screen.getByText('home')).toBeInTheDocument();
  });

  it('the links at the top open each heading, and Back returns to the one before', () => {
    renderAt('/policies#terms');
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Public policies' })).getByRole('link', { name: 'Security' }));
    expect(at.hash).toBe('#security');
    act(() => go(-1));
    expect(at.hash).toBe('#terms');
    expect(scrolled).toEqual(['terms', 'security', 'terms']);
  });

  it('"All policies" beside each heading goes back to the list, and Back to the policy', () => {
    renderAt('/policies#security');
    const back = screen.getAllByRole('link', { name: 'All policies' });
    expect(back).toHaveLength(4);
    fireEvent.click(back[3]);
    expect(screen.getByRole('navigation', { name: 'Public policies' })).toHaveFocus();
    act(() => go(-1));
    expect(screen.getByRole('heading', { level: 2, name: 'Security & Vulnerability Disclosure' })).toHaveFocus();
  });

  it('warns users never to submit wallet secrets', () => {
    renderAt('/policies');
    expect(screen.getByText(/Never submit an existing seed phrase, private key/i)).toBeInTheDocument();
  });

  it('does not direct vulnerability details into a public issue', () => {
    renderAt('/policies#security');
    expect(screen.getByText(/Do not include exploit details/i)).toBeInTheDocument();
    const reportLink = screen.getByRole('link', { name: /email the security team privately/i });
    expect(reportLink).toHaveAttribute('href', 'mailto:security@wrfcoin.com');
    // The disclosure channel must be private — never a public issue tracker.
    expect(reportLink.getAttribute('href')).not.toMatch(/github\.com|issues/i);
  });
});
