/**
 * @jest-environment jsdom
 */
import { jest } from '@jest/globals';
import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { MemoryRouter } from 'react-router';

// ---------------------------------------------------------------------------
// Mocks — must be set up before dynamically importing the component
// ---------------------------------------------------------------------------

const mockWalletContext = {
  isConnected: false,
  isConnecting: false,
  account: null as string | null,
  chainId: null as string | number | null,
  balance: '0',
  formattedBalance: '0 WRF',
  shortAccount: null,
  activeProvider: null,
  error: null,
  isLoadingBalance: false,
  connectWallet: jest.fn(),
  disconnectWallet: jest.fn(),
  refreshBalance: jest.fn(),
  openWalletSelector: jest.fn(),
  closeWalletSelector: jest.fn(),
  showWalletSelector: false,
  signMessage: jest.fn(),
  switchChain: jest.fn(),
  availableProviders: [],
  isWalletConnected: false,
  currentAccount: null,
};

await jest.unstable_mockModule('../../contexts/WalletContext.jsx', () => ({
  useWallet: () => mockWalletContext,
}));

const mockGenerateNewMnemonic = jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue('word '.repeat(12).trim());
const mockCreateWalletFromMnemonic = jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue({
  address: '0x' + 'a'.repeat(40),
  sessionId: 'test',
});
const mockImportWalletFromMnemonic = jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue({
  address: '0x' + 'b'.repeat(40),
  sessionId: 'test',
});
const mockImportWalletFromPrivateKey = jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue({
  address: '0x' + 'c'.repeat(40),
  sessionId: 'test',
});
const mockValidateMnemonicPhrase = jest.fn().mockReturnValue(true);

await jest.unstable_mockModule('../../utils/walletUtils.ts', () => ({
  walletManager: {
    generateNewMnemonic: (...args: unknown[]) => mockGenerateNewMnemonic(...args),
    createWalletFromMnemonic: (...args: unknown[]) => mockCreateWalletFromMnemonic(...args),
    importWalletFromMnemonic: (...args: unknown[]) => mockImportWalletFromMnemonic(...args),
    importWalletFromPrivateKey: (...args: unknown[]) => mockImportWalletFromPrivateKey(...args),
    validateMnemonicPhrase: (...args: unknown[]) => mockValidateMnemonicPhrase(...args),
  },
}));

const mockNavigate = jest.fn();
let mockLocationState: unknown = null;
await jest.unstable_mockModule('react-router', () => ({
  useNavigate: () => mockNavigate,
  useLocation: () => ({ state: mockLocationState }),
}));

await jest.unstable_mockModule('../../components/wallet/v2/HardwareWalletSection.jsx', () => ({
  default: function MockHardwareWalletSection({ onWalletConnected }: { onWalletConnected?: () => void }) {
    return React.createElement('div', { 'data-testid': 'hardware-wallet-mock' }, 'Hardware Wallet Mock');
  },
}));

// Stub @mui/material barrel to prevent 1200+ VM modules from loading in ESM mode.
// These passthrough stubs preserve rendered text so assertions on content still pass.
await jest.unstable_mockModule('@mui/material', () => ({
  Stepper: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', { 'data-testid': 'stepper' }, children),
  Step: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', { 'data-testid': 'step' }, children),
  StepLabel: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', { className: 'step-label' }, children),
  Box: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', null, children),
  Typography: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('span', null, children),
  CircularProgress: () =>
    React.createElement('span', { 'data-testid': 'loading-spinner' }),
  Collapse: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', null, children),
}));

await jest.unstable_mockModule('../../components/DesignSystem', () => ({
  WrfButton: ({
    children,
    onClick,
    disabled,
    loading,
    type,
  }: {
    children?: React.ReactNode;
    onClick?: () => void;
    disabled?: boolean;
    loading?: boolean;
    type?: string;
  }) =>
    React.createElement('button', { onClick, disabled: disabled || loading, type }, children),
  WrfCard: ({ children, headerTitle }: { children?: React.ReactNode; headerTitle?: string }) =>
    React.createElement('div', null, headerTitle && React.createElement('div', null, headerTitle), children),
  WrfAlert: ({
    children,
    title,
    severity,
  }: {
    children?: React.ReactNode;
    title?: string;
    severity?: string;
  }) =>
    React.createElement(
      'div',
      { role: 'alert', 'data-severity': severity },
      title && React.createElement('strong', null, title),
      children,
    ),
  WrfInput: ({
    value,
    onChange,
    placeholder,
    label,
    type,
    id,
  }: {
    value?: string;
    onChange?: React.ChangeEventHandler<HTMLInputElement>;
    placeholder?: string;
    label?: string;
    type?: string;
    id?: string;
  }) =>
    React.createElement('input', {
      value,
      onChange,
      placeholder: placeholder ?? label,
      type: type ?? 'text',
      id,
    }),
  WrfThemeProvider: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', null, children),
}));

await jest.unstable_mockModule('../../components/auth/SocialLoginButton', () => ({
  SocialLoginButton: ({ label, onClick }: { label?: string; onClick?: () => void }) =>
    React.createElement('button', { onClick }, label ?? 'Social Login'),
  default: ({ label, onClick }: { label?: string; onClick?: () => void }) =>
    React.createElement('button', { onClick }, label ?? 'Social Login'),
}));

const mockRegisterPasskey = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const mockSaveStoredPasskey = jest.fn();
const mockLoadStoredPasskey = jest.fn<() => unknown>().mockReturnValue(null);
// The real helpers stay (the wallet login service imports them); only registration and the RP ID are faked.
const actualPasskey = await import('../../services/walletCrypto/passkey.ts');
await jest.unstable_mockModule('../../services/walletCrypto/passkey', () => ({
  ...actualPasskey,
  registerPasskey: (...args: unknown[]) => mockRegisterPasskey(...args),
  passkeyRpId: (host: string) => host,
}));
await jest.unstable_mockModule('../../services/walletCrypto/passkeySend', () => ({
  loadStoredPasskey: () => mockLoadStoredPasskey(),
  saveStoredPasskey: (...args: unknown[]) => mockSaveStoredPasskey(...args),
}));
const mockReadVault = jest.fn<() => unknown>().mockReturnValue(null);
const actualVault = await import('../../services/walletVault.ts');
await jest.unstable_mockModule('../../services/walletVault.ts', () => ({ ...actualVault, readVault: () => mockReadVault() }));

// The public build's 12-word setup, reduced to "finish": it calls onComplete as a real unlock does.
await jest.unstable_mockModule('../../components/wallet/WebWalletSetup', () => ({
  default: ({ onComplete }: { onComplete: (address: string) => void }) =>
    React.createElement('button', { onClick: () => onComplete('0x' + 'd'.repeat(40)) }, 'Finish 12-word setup'),
}));

global.fetch = jest.fn() as typeof global.fetch;

const { default: OnboardingPage, FAUCET_TERMS, FORECAST_NEEDS_PHRASE, PASSKEY_EARNING_NOTE, PASSKEY_PRIMARY_TITLE, PHRASE_ADVANCED_LABEL } = await import('../OnboardingPage');
const { default: FEATURES } = await import('../../config/features');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const theme = createTheme();

const renderPage = () =>
  render(
    <MemoryRouter>
      <ThemeProvider theme={theme}>
        <OnboardingPage />
      </ThemeProvider>
    </MemoryRouter>,
  );

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('OnboardingPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    mockWalletContext.isConnected = false;
    mockWalletContext.isConnecting = false;
    mockWalletContext.account = null;
    mockWalletContext.chainId = null;
    (global.fetch as ReturnType<typeof jest.fn>).mockReset();
    mockRegisterPasskey.mockResolvedValue({ credentialId: new Uint8Array(1), publicKeyXY: new Uint8Array(64), rpId: 'localhost' });
    mockLoadStoredPasskey.mockReturnValue(null);
    mockReadVault.mockReturnValue(null);
    mockLocationState = null;
  });

  describe('public build: return to the page that asked for an unlock', () => {
    const flags = FEATURES as { publicReadonly: boolean; fullStudio: boolean };
    let saved: { publicReadonly: boolean; fullStudio: boolean };
    beforeEach(() => { saved = { publicReadonly: flags.publicReadonly, fullStudio: flags.fullStudio }; flags.publicReadonly = true; flags.fullStudio = false; });
    afterEach(() => { flags.publicReadonly = saved.publicReadonly; flags.fullStudio = saved.fullStudio; });

    it('sent from connecting a station: goes back there after the unlock', () => {
      mockLocationState = { returnTo: '/onboarding#station' };
      renderPage();
      fireEvent.click(screen.getByText('Finish 12-word setup'));
      expect(mockNavigate).toHaveBeenCalledWith('/onboarding#station');
    });

    it('sent from /forecast/new with passkeys on: says why, hides the passkey card, opens the 12-word wallet, goes back', () => {
      const previous = FEATURES.passkeyWallet;
      try {
        (FEATURES as { passkeyWallet: boolean }).passkeyWallet = true;
        mockLocationState = { returnTo: '/forecast/new' };
        renderPage();
        expect(screen.getByText(FORECAST_NEEDS_PHRASE)).toHaveTextContent(/12 or 24 recovery words.*passkey wallets can't sign/i);
        expect(screen.queryByTestId('onboarding-passkey-primary')).toBeNull();
        // The 12-word section is open without touching its toggle: its setup is already rendered.
        expect(screen.getByRole('button', { name: PHRASE_ADVANCED_LABEL })).toBeInTheDocument();
        fireEvent.click(screen.getByText('Finish 12-word setup'));
        expect(mockNavigate).toHaveBeenCalledWith('/forecast/new');
      } finally {
        (FEATURES as { passkeyWallet: boolean }).passkeyWallet = previous;
      }
    });

    it('not sent from /forecast/new: no forecast notice, passkey card still first', () => {
      const previous = FEATURES.passkeyWallet;
      try {
        (FEATURES as { passkeyWallet: boolean }).passkeyWallet = true;
        mockLocationState = { returnTo: '/onboarding#station' };
        renderPage();
        expect(screen.queryByText(FORECAST_NEEDS_PHRASE)).toBeNull();
        expect(screen.getByTestId('onboarding-passkey-primary')).toBeInTheDocument();
        // The passkey card says up front that earning from a station and forecasting need the 12-word wallet.
        expect(screen.getByText(PASSKEY_EARNING_NOTE)).toBeInTheDocument();
        expect(PASSKEY_EARNING_NOTE).toMatch(/station that earns/);
        expect(PASSKEY_EARNING_NOTE).toMatch(/forecast/);
      } finally {
        (FEATURES as { passkeyWallet: boolean }).passkeyWallet = previous;
      }
    });

    it('sent from a friend challenge: goes back to that invitation', () => {
      mockLocationState = { returnTo: '/challenges/ABCD-2345' };
      renderPage();
      fireEvent.click(screen.getByText('Finish 12-word setup'));
      expect(mockNavigate).toHaveBeenCalledWith('/challenges/ABCD-2345');
    });

    it('a return path outside the allowlist is ignored', () => {
      mockLocationState = { returnTo: 'https://evil.example/' };
      renderPage();
      fireEvent.click(screen.getByText('Finish 12-word setup'));
      expect(mockNavigate).not.toHaveBeenCalled();
    });

    it('no return path: stays in onboarding', () => {
      renderPage();
      fireEvent.click(screen.getByText('Finish 12-word setup'));
      expect(mockNavigate).not.toHaveBeenCalled();
    });
  });

  it('renders stepper with 4 step labels', () => {
    renderPage();

    expect(screen.getByText('Wallet Setup')).toBeInTheDocument();
    expect(screen.getByText('Fund Wallet')).toBeInTheDocument();
    expect(screen.getByText('Hardware Wallet')).toBeInTheDocument();
    expect(screen.getByText('Complete')).toBeInTheDocument();
  });

  it('starts on wallet setup step showing "Create New Wallet"', () => {
    renderPage();

    expect(screen.getByText('Create New Wallet')).toBeInTheDocument();
  });

  it('shows the faucet terms before any wallet is created', () => {
    renderPage();
    const terms = screen.getByTestId('onboarding-faucet-terms');
    expect(terms).toHaveTextContent('10 test WRF per claim');
    expect(terms).toHaveTextContent('One claim per address every 24 hours.');
    expect(terms).toHaveTextContent('Test coins have no value');
    expect(FAUCET_TERMS).toHaveLength(3);
    // Faucet not open in this build: say so, but still let the newcomer make a wallet.
    expect(terms).toHaveTextContent('The faucet is not paying out yet');
    // The terms render ahead of the wallet-creation choice in document order.
    const create = screen.getByText('Create New Wallet');
    expect(terms.compareDocumentPosition(create) & terms.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(mockCreateWalletFromMnemonic).not.toHaveBeenCalled();
  });

  it('passkey flag off: no passkey card, the 12-word wallet is shown directly (no Advanced toggle)', () => {
    const previous = FEATURES.passkeyWallet;
    try {
      (FEATURES as { passkeyWallet: boolean }).passkeyWallet = false;
      renderPage();
      expect(screen.queryByTestId('onboarding-passkey-primary')).toBeNull();
      expect(screen.queryByText(PHRASE_ADVANCED_LABEL)).toBeNull();
      expect(screen.getByText('Create New Wallet')).toBeInTheDocument();
    } finally {
      (FEATURES as { passkeyWallet: boolean }).passkeyWallet = previous;
    }
  });

  it('passkey flag on, a damaged saved wallet here: no offer to create a passkey wallet first, and the phrase part is open', () => {
    const previous = FEATURES.passkeyWallet;
    try {
      (FEATURES as { passkeyWallet: boolean }).passkeyWallet = true;
      localStorage.setItem('wrfcoin_wallet_vault_v1', '{broken');
      renderPage();
      expect(screen.queryByTestId('onboarding-passkey-primary')).toBeNull();
      expect(screen.getByText('Create New Wallet')).toBeInTheDocument(); // the phrase part is open (its content is stubbed here)
    } finally {
      localStorage.removeItem('wrfcoin_wallet_vault_v1');
      (FEATURES as { passkeyWallet: boolean }).passkeyWallet = previous;
    }
  });

  it('passkey flag on: the passkey wallet comes first and the 12-word wallet is Advanced and closed', () => {
    const previous = FEATURES.passkeyWallet;
    try {
      (FEATURES as { passkeyWallet: boolean }).passkeyWallet = true;
      renderPage();
      const card = screen.getByTestId('onboarding-passkey-primary');
      expect(card).toHaveTextContent(PASSKEY_PRIMARY_TITLE);
      expect(card).toHaveTextContent('No recovery phrase is created');
      expect(card).toHaveTextContent('we never ask for your email');
      expect(screen.getByRole('button', { name: 'Create with Face ID or fingerprint' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Use a security key (YubiKey)' })).toBeInTheDocument();
      const toggle = screen.getByRole('button', { name: PHRASE_ADVANCED_LABEL });
      // Closed: the phrase flow is not rendered until asked for.
      expect(screen.queryByText('Create New Wallet')).toBeNull();
      // The passkey card precedes the Advanced section.
      expect(card.compareDocumentPosition(toggle) & card.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      fireEvent.click(toggle);
      expect(screen.getByText('Create New Wallet')).toBeInTheDocument();
    } finally {
      (FEATURES as { passkeyWallet: boolean }).passkeyWallet = previous;
    }
  });

  it('passkey flag on: a browser that already holds a 12-word wallet opens the Advanced section at once', () => {
    const previous = FEATURES.passkeyWallet;
    try {
      (FEATURES as { passkeyWallet: boolean }).passkeyWallet = true;
      mockReadVault.mockReturnValue({ address: '0x' + 'd'.repeat(40) });
      renderPage();
      expect(screen.getByText('Unlock the wallet saved in this browser')).toBeInTheDocument();
    } finally {
      (FEATURES as { passkeyWallet: boolean }).passkeyWallet = previous;
    }
  });

  it('passkey flag on: the create button calls WebAuthn from the click, saves the public record and opens the passkey page', async () => {
    const previous = FEATURES.passkeyWallet;
    try {
      (FEATURES as { passkeyWallet: boolean }).passkeyWallet = true;
      renderPage();
      fireEvent.click(screen.getByRole('button', { name: 'Create with Face ID or fingerprint' }));
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/wallet#passkey'));
      expect(mockRegisterPasskey).toHaveBeenCalledWith(expect.any(String), 'WRFCoin passkey wallet', undefined, 'any');
      expect(mockSaveStoredPasskey).toHaveBeenCalledTimes(1);
    } finally {
      (FEATURES as { passkeyWallet: boolean }).passkeyWallet = previous;
    }
  });

  it('passkey flag on: a closed prompt creates nothing and says so calmly', async () => {
    const previous = FEATURES.passkeyWallet;
    try {
      (FEATURES as { passkeyWallet: boolean }).passkeyWallet = true;
      mockRegisterPasskey.mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'NotAllowedError' }));
      renderPage();
      fireEvent.click(screen.getByRole('button', { name: 'Use a security key (YubiKey)' }));
      expect(await screen.findByText(/Nothing was created; you can try again/)).toBeInTheDocument();
      expect(mockSaveStoredPasskey).not.toHaveBeenCalled();
      expect(mockNavigate).not.toHaveBeenCalled();
    } finally {
      (FEATURES as { passkeyWallet: boolean }).passkeyWallet = previous;
    }
  });

  it('passkey flag on: a device that already has a passkey wallet is offered to open it', () => {
    const previous = FEATURES.passkeyWallet;
    try {
      (FEATURES as { passkeyWallet: boolean }).passkeyWallet = true;
      mockLoadStoredPasskey.mockReturnValueOnce({ credentialId: new Uint8Array(1), publicKeyXY: new Uint8Array(64), rpId: 'wrfcoin.com' });
      renderPage();
      fireEvent.click(screen.getByRole('button', { name: 'Open my passkey wallet' }));
      expect(mockNavigate).toHaveBeenCalledWith('/wallet#passkey');
    } finally {
      (FEATURES as { passkeyWallet: boolean }).passkeyWallet = previous;
    }
  });

  it('does NOT offer to import an existing wallet secret (security 2026-08-17)', () => {
    renderPage();

    // The "Import Existing Wallet" card (paste a recovery phrase / private key)
    // was removed. The safe options — create-new and connect-browser-wallet —
    // remain. (MUI Collapse renders its children into the DOM even while
    // collapsed, so a queryByText miss here means the card is truly gone, not
    // merely hidden.)
    expect(screen.queryByText('Import Existing Wallet')).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Restore a wallet using your mnemonic phrase or private key/i),
    ).not.toBeInTheDocument();
    expect(screen.getAllByText('Connect Browser Wallet').length).toBeGreaterThan(0);
  });

  it('shows skip button on hardware wallet step', () => {
    localStorage.setItem(
      'wrfcoin_onboarding',
      JSON.stringify({
        currentStep: 2,
        completedSteps: {
          '0': { walletAddress: '0x' + 'a'.repeat(40) },
          '1': {},
        },
        walletAddress: '0x' + 'a'.repeat(40),
      }),
    );

    renderPage();

    expect(screen.getByText('Skip This Step')).toBeInTheDocument();
  });

  it('shows completion screen on step 3', () => {
    localStorage.setItem(
      'wrfcoin_onboarding',
      JSON.stringify({
        currentStep: 3,
        completedSteps: {
          '0': { walletAddress: '0x' + 'a'.repeat(40) },
          '1': { txHash: '0x' + 'f'.repeat(64) },
          '2': { skipped: true },
        },
        walletAddress: '0x' + 'a'.repeat(40),
      }),
    );

    renderPage();

    expect(screen.getByText('You\'re All Set!')).toBeInTheDocument();
  });

  it('displays faucet error message on 429 response (faucet open)', async () => {
    // The claim flow exists only once the build says the faucet is funded.
    const previousEnv = (globalThis as any).__VITE_ENV__;
    (globalThis as any).__VITE_ENV__ = { ...(previousEnv ?? {}), VITE_FAUCET_OPEN: 'true' };
    try {
      localStorage.setItem(
        'wrfcoin_onboarding',
        JSON.stringify({
          currentStep: 1,
          completedSteps: {
            '0': { walletAddress: '0x' + 'a'.repeat(40) },
          },
          walletAddress: '0x' + 'a'.repeat(40),
        }),
      );

      const fetchMock = global.fetch as ReturnType<typeof jest.fn>;

      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          challengeId: 'challenge-123',
          question: 'What is 2 + 2?',
        }),
      } as Response);

      fetchMock.mockResolvedValueOnce({
        ok: false,
        status: 429,
        json: async () => ({
          message: 'Rate limit exceeded. Try again later.',
        }),
      } as Response);

      renderPage();

      expect(
        screen.getByText(
          'Experimental testnet only — WRF coins are valueless and have no monetary value.',
        ),
      ).toBeInTheDocument();

      await waitFor(() => {
        expect(screen.getByText('What is 2 + 2?')).toBeInTheDocument();
      });

      const answerInput = screen.getByPlaceholderText('Enter the answer');
      fireEvent.change(answerInput, { target: { value: '4' } });

      const claimButton = screen.getByText('Claim Tokens');
      fireEvent.click(claimButton);

      await waitFor(() => {
        expect(
          screen.getByText('Rate limit exceeded. Try again later.'),
        ).toBeInTheDocument();
      });
    } finally {
      (globalThis as any).__VITE_ENV__ = previousEnv;
    }
  });

  describe('spent faucet question recovery', () => {
    let previousEnv: unknown;
    beforeEach(() => {
      previousEnv = (globalThis as any).__VITE_ENV__;
      (globalThis as any).__VITE_ENV__ = { ...(previousEnv as any ?? {}), VITE_FAUCET_OPEN: 'true' };
      localStorage.setItem('wrfcoin_onboarding', JSON.stringify({ currentStep: 1,
        completedSteps: { '0': { walletAddress: '0x' + 'a'.repeat(40) } }, walletAddress: '0x' + 'a'.repeat(40) }));
    });
    afterEach(() => { (globalThis as any).__VITE_ENV__ = previousEnv; });
    const question = (id: string, text: string) => ({ ok: true, json: async () => ({ challengeId: id, question: text }) });
    const submit = async () => {
      fireEvent.change(await screen.findByPlaceholderText('Enter the answer'), { target: { value: '4' } });
      fireEvent.click(screen.getByText('Claim Tokens'));
    };

    it.each(['Incorrect captcha answer', 'Challenge not found or expired'])('replaces a consumed challenge after %s', async message => {
      const fetchMock = global.fetch as ReturnType<typeof jest.fn>;
      fetchMock.mockResolvedValueOnce(question('first', 'What is 2 + 2?'))
        .mockResolvedValueOnce({ ok: false, status: 400, json: async () => ({ error: { code: 'CAPTCHA_FAILED', message } }) })
        .mockResolvedValueOnce(question('second', 'What is 1 + 3?'))
        .mockResolvedValueOnce({ ok: true, json: async () => ({ txHash: 'ab'.repeat(32), amount: '100' }) });
      renderPage(); await submit();
      expect(await screen.findByText('What is 1 + 3?')).toBeInTheDocument();
      expect(screen.getByPlaceholderText('Enter the answer')).toHaveValue('');
      await submit();
      expect(await screen.findByText('Tokens Claimed!')).toBeInTheDocument();
      expect(JSON.parse((fetchMock.mock.calls[3][1] as { body: string }).body).challengeId).toBe('second');
    });

    it('a failed replacement leaves a reachable retry, never the consumed question', async () => {
      const fetchMock = global.fetch as ReturnType<typeof jest.fn>;
      fetchMock.mockResolvedValueOnce(question('first', 'What is 2 + 2?'))
        .mockResolvedValueOnce({ ok: false, status: 400, json: async () => ({ error: { code: 'CAPTCHA_FAILED' } }) })
        .mockRejectedValueOnce(new Error('offline'));
      renderPage(); await submit();
      expect(await screen.findByText('Retry Loading Challenge')).toBeEnabled();
      expect(screen.queryByText('What is 2 + 2?')).not.toBeInTheDocument();
      fetchMock.mockResolvedValueOnce(question('third', 'What is 3 + 3?'));
      fireEvent.click(screen.getByText('Retry Loading Challenge'));
      expect(await screen.findByText('What is 3 + 3?')).toBeInTheDocument();
    });

    it('an uncertain claim is not automatically replayed, and pending has no retry button', async () => {
      const fetchMock = global.fetch as ReturnType<typeof jest.fn>;
      fetchMock.mockResolvedValueOnce(question('first', 'What is 2 + 2?'))
        .mockResolvedValueOnce({ ok: false, status: 409, json: async () => ({ error: { code: 'CLAIM_PENDING', message: 'Awaiting confirmation' } }) });
      renderPage(); await submit();
      expect(await screen.findByText('Claim awaiting confirmation')).toBeInTheDocument();
      expect(screen.queryByText('Claim Tokens')).not.toBeInTheDocument();
      expect(screen.queryByText('Retry Loading Challenge')).not.toBeInTheDocument();
      // No red error box beside the pending notice, and the backend's own wording is not shown.
      expect(screen.queryByText('Awaiting confirmation')).not.toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it.each([
      ['a network failure', () => Promise.reject(new Error('offline'))],
      ['a codeless 502 proxy page', async () => ({ ok: false, status: 502, json: async () => { throw new SyntaxError('Unexpected token <'); } })],
      ['a codeless 504', async () => ({ ok: false, status: 504, json: async () => ({}) })],
      ['a codeless 524', async () => ({ ok: false, status: 524, json: async () => { throw new SyntaxError('Unexpected token <'); } })],
      ['a success without a txHash', async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) })],
    ])('%s shows the pending outcome, no re-claim, and no extra requests', async (_label, claimReply) => {
      const fetchMock = global.fetch as ReturnType<typeof jest.fn>;
      fetchMock.mockResolvedValueOnce(question('first', 'What is 2 + 2?')).mockImplementationOnce(claimReply as any);
      renderPage(); await submit();
      expect(await screen.findByText('Claim awaiting confirmation')).toBeInTheDocument();
      expect(screen.getByText(/Could not confirm the claim/)).toBeInTheDocument();
      expect(screen.queryByText('Claim Tokens')).not.toBeInTheDocument();
      expect(screen.queryByText('Retry Loading Challenge')).not.toBeInTheDocument();
      expect(screen.queryByText('What is 2 + 2?')).not.toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('a coded 502 refusal is a plain error, not a pending claim', async () => {
      const fetchMock = global.fetch as ReturnType<typeof jest.fn>;
      fetchMock.mockResolvedValueOnce(question('first', 'What is 2 + 2?'))
        .mockResolvedValueOnce({ ok: false, status: 502, json: async () => ({ error: { code: 'FAUCET_TRANSFER_FAILED', message: 'Transfer rejected' } }) });
      renderPage(); await submit();
      expect(await screen.findByText('Transfer rejected')).toBeInTheDocument();
      expect(screen.queryByText('Claim awaiting confirmation')).not.toBeInTheDocument();
    });

    it('pending offers Continue, which records the pending claim and reaches the summary', async () => {
      const fetchMock = global.fetch as ReturnType<typeof jest.fn>;
      fetchMock.mockResolvedValueOnce(question('first', 'What is 2 + 2?'))
        .mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({ error: { code: 'FAUCET_UNCONFIRMED', message: 'Could not be confirmed' } }) });
      renderPage(); await submit();
      fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));
      const saved = JSON.parse(localStorage.getItem('wrfcoin_onboarding') ?? '{}');
      expect(saved.completedSteps['1']).toEqual({ faucetPending: true });
    });
  });

  it('faucet off by default: an honest unfunded notice, no challenge request, no claim', async () => {
    localStorage.setItem(
      'wrfcoin_onboarding',
      JSON.stringify({
        currentStep: 1,
        completedSteps: { '0': { walletAddress: '0x' + 'a'.repeat(40) } },
        walletAddress: '0x' + 'a'.repeat(40),
      }),
    );
    renderPage();
    expect(screen.getByText('The faucet is not funded yet')).toBeInTheDocument();
    expect(screen.getByText(/An opening block is not yet available/)).toBeInTheDocument();
    expect(screen.queryByText('Claim Tokens')).not.toBeInTheDocument();
    expect(global.fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Continue without test tokens'));
    const saved = JSON.parse(localStorage.getItem('wrfcoin_onboarding') ?? '{}');
    expect(saved.completedSteps['1']).toEqual({ faucetUnavailable: true });
  });

  it('shows browser compatibility warning when WebUSB is unavailable', () => {
    const usbDescriptor = Object.getOwnPropertyDescriptor(navigator, 'usb');
    if (usbDescriptor) {
      Object.defineProperty(navigator, 'usb', {
        value: undefined,
        configurable: true,
      });
    }

    localStorage.setItem(
      'wrfcoin_onboarding',
      JSON.stringify({
        currentStep: 2,
        completedSteps: {
          '0': { walletAddress: '0x' + 'a'.repeat(40) },
          '1': {},
        },
        walletAddress: '0x' + 'a'.repeat(40),
      }),
    );

    renderPage();

    expect(screen.getByText(/Chrome or Edge/i)).toBeInTheDocument();

    if (usbDescriptor) {
      Object.defineProperty(navigator, 'usb', usbDescriptor);
    }
  });
});
