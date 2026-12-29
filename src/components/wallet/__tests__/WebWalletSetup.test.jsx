import React from 'react';
import { jest } from '@jest/globals';
import { cleanup, fireEvent, render, screen, waitFor, configure } from '@testing-library/react';
import { webcrypto, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createWebLocksStub, installWebLocks } from '../../../services/__fixtures__/webLocksStub';
// Each flow runs real BIP-39/KDF work: measured 2.7-5.2 s per test on origin/main when isolated,
// so the 5 s default is marginal under full-suite load. Budget is a timing limit, not a behavior one.
jest.setTimeout(30000);
// Opening a saved wallet derives its key again, which is slow on purpose, so waits get more than the default second.
configure({ asyncUtilTimeout: 10_000 });
const restoreLocks = installWebLocks(createWebLocksStub());
afterAll(restoreLocks);
import { ed25519 } from '@noble/curves/ed25519.js';
Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
const { Mnemonic, sha256 } = await import('ethers');
// ethers' Node SHA implementation returns a foreign-realm Buffer in jsdom.
// Preserve real SHA-256, copying its result to this realm for BytesLike checks.
sha256.register(data => new Uint8Array(createHash('sha256').update(data).digest()));
afterAll(() => sha256.register(sha256._));
it('validates the published BIP-39 vector with the real checksum implementation', () => { expect(Mnemonic.phraseToEntropy(vector.mnemonic)).toBe('0x' + '00'.repeat(16)); });
const vector = JSON.parse(readFileSync('contract-fixtures/wallet-key-scheme-vector.json', 'utf8'));
const password = 'synthetic-browser-password';
const { getAuthToken, setAuthToken, clearAuthToken } = await import('../../../services/authTokenStore');
const login = jest.fn();
const clearSession = jest.fn(() => clearAuthToken());
await jest.unstable_mockModule('../../../services/walletAuthService.ts', () => ({
  clearWalletAuthSession: clearSession, loginWalletWithEd25519: login,
  loginWalletWithSigner: jest.fn(async () => { throw new Error('Unexpected EVM login'); }),
}));
await jest.unstable_mockModule('../../../services/apiClient/index.ts', () => ({ walletService: { getBalance: jest.fn(async () => ({ balance: '0' })) }, stationRegistrationService: { getMobileStationStatus: jest.fn(async () => { throw new Error('unavailable'); }) }, weatherService: { getStationOwnership: jest.fn(async () => { throw new Error('unavailable'); }) } }));
const { WalletProvider } = await import('../../../contexts/WalletContext.jsx');
const { walletProviderManager } = await import('../../../services/walletProviders/WalletProviderManager.js');
const { walletManager } = await import('../../../utils/walletUtils.ts');
const { readVault, saveVault, unlockVault, VAULT_UNSUPPORTED_MESSAGE } = await import('../../../services/walletVault');
const secureStorage = await import('../../../services/secureWalletStorage');
const { getSecureWallet } = secureStorage;
const { isOldWalletRecord, keptOldRecordKeys } = await import('../../../services/oldWalletRecord');
const { walletLeftovers } = await import('../../../services/walletLeftovers');
const { deleteSavedOldRecord, saveAndOpenOldWallet } = await import('../../../services/oldWalletSave');
const { bytesToHex, deriveLegacyMixedCaseAccount } = await import('../../../services/walletCrypto/firstPartyKeys');
const { default: EncryptionService } = await import('../../../services/encryptionService');
let storageWrites;
const realSetItem = Storage.prototype.setItem;
const { default: WebWalletSetup } = await import('../WebWalletSetup');
const { default: PublicWalletSetupProvider } = await import('../PublicWalletSetupProvider');
const { default: FirstPartyWalletProvider } = await import('../FirstPartyWalletProvider');
const { default: OwnWalletAddress } = await import('../../../pages/OwnWalletAddress');
const { MemoryRouter } = await import('react-router-dom');
const done = jest.fn();
const mount = () => render(<WalletProvider passive={false}><WebWalletSetup onComplete={done} /></WalletProvider>);
const fillPassword = () => {
  fireEvent.change(screen.getByLabelText('Browser password'), { target: { value: password } });
  fireEvent.change(screen.getByLabelText('Confirm browser password'), { target: { value: password } });
};
const prepare = async (mode = 'create') => {
  fireEvent.click(screen.getByRole('button', { name: mode === 'create' ? 'Create New Wallet' : 'Import Recovery Phrase' }));
  fillPassword();
  if (mode === 'import') fireEvent.change(screen.getByLabelText('Recovery phrase'), { target: { value: vector.mnemonic } });
  fireEvent.click(screen.getByRole('button', { name: mode === 'create' ? 'Generate Recovery Words' : 'Review Backup' }));
  await screen.findByRole('heading', { name: 'Back up your recovery words' });
};
const verify = () => {
  fireEvent.click(screen.getByRole('button', { name: 'I have written down my words' }));
  expect(screen.queryByRole('list', { name: 'Recovery words' })).toBeNull();
  fireEvent.change(screen.getByLabelText('Verify your backup'), { target: { value: vector.mnemonic } });
  fireEvent.click(screen.getByRole('checkbox'));
};
// Check raw keys/values and the session payload decryptable with a key in
// the same storage. Ciphertext in the password-derived vault is allowed.
const assertPublicStorageOnly = () => {
  const written = new Map();
  for (const [key, value] of storageWrites.mock.calls) {
    expect(key).not.toMatch(/mnemonic|private.?key|seed|passphrase/i);
    expect(value).not.toContain(vector.mnemonic);
    expect(value).not.toContain(password);
    expect(value).not.toMatch(/"(?:mnemonic|privateKey|seed|passphrase)"\s*:/i);
    written.set(key, value);
    if (key === 'wrfcoin_wallet_secure' || key === 'wrfcoin_wallet_imported_secure') {
      const secret = written.get('wrfcoin_wallet_session_secret') || sessionStorage.getItem('wrfcoin_wallet_session_secret');
      const payload = JSON.parse(EncryptionService.decrypt(JSON.parse(value), secret));
      expect(Object.keys(payload).sort()).toEqual(['address', 'publicKey']);
    }
  }
  for (const storage of [localStorage, sessionStorage]) {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      const value = storage.getItem(key);
      expect(key).not.toMatch(/mnemonic|private.?key|seed|passphrase/i);
      expect(value).not.toContain(vector.mnemonic);
      expect(value).not.toContain(password);
      expect(value).not.toMatch(/"(?:mnemonic|privateKey|seed|passphrase)"\s*:/i);
    }
  }
  const session = getSecureWallet();
  if (session) {
    expect(Object.keys(session).sort()).toEqual(['address', 'publicKey']);
    expect(session.address).toBe(vector.address);
    expect(session.publicKey).toMatch(/^[0-9a-f]{64}$/);
  }
  expect(secureStorage.getSecureImportedWallet()).toBeNull();
};
beforeEach(async () => {
  storageWrites = jest.spyOn(Storage.prototype, 'setItem');
  jest.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 9, 2, 12));
  await walletProviderManager.disconnect(); localStorage.clear(); sessionStorage.clear(); done.mockClear(); login.mockReset(); clearSession.mockClear(); setAuthToken('synthetic-previous-login');
  jest.spyOn(walletManager, 'generateNewMnemonic').mockResolvedValue(vector.mnemonic);
  jest.spyOn(walletProviderManager, 'autoConnect').mockResolvedValue(null);
  jest.spyOn(console, 'error').mockImplementation(() => {});
  walletProviderManager.getProvider('custom').config = { chainId: '777', walletAuthOrigin: 'https://wallet.example.invalid', walletAuthChainId: '777', walletAuthNetwork: 'testnet' };
  login.mockImplementation(async (address, publicKey, sign) => {
    // First activation must discard the prior session. A same-tab route
    // remount can authenticate the already-unlocked account again.
    expect(getAuthToken()).toBe(login.mock.calls.length > 1 ? `synthetic-login:${address}` : '');
    const now = Date.now();
    const message = ['wrfcoin_wallet_login_ed25519_v1', 'wallet.example.invalid wants you to sign in with your WRFCoin ed25519 account:', address, '', 'Sign in to WRFCoin Testnet.', '', 'URI: https://wallet.example.invalid', 'Version: 1', 'Scheme: ed25519', 'Chain ID: 777', 'Network: testnet', `Nonce: ${'ab'.repeat(32)}`, `Issued At: ${new Date(now - 1000).toISOString()}`, `Expiration Time: ${new Date(now + 60000).toISOString()}`].join('\n');
    const signature = await sign(message);
    const fromHex = hex => Uint8Array.from(hex.match(/.{2}/g), b => parseInt(b, 16));
    expect(ed25519.verify(fromHex(signature), new TextEncoder().encode(message), fromHex(publicKey))).toBe(true);
    setAuthToken(`synthetic-login:${address}`);
    return { token: 'synthetic-login-token' };
  });
});
afterEach(async () => { cleanup(); await walletProviderManager.disconnect(); walletManager.lockWallet(); clearAuthToken(); jest.restoreAllMocks(); localStorage.clear(); sessionStorage.clear(); });

it.each(['create', 'import'])('%s persists and activates the canonical wallet only after the hidden-word backup check', async mode => {
  mount(); const create = jest.spyOn(walletManager, 'createWalletFromMnemonic');
  await prepare(mode);
  assertPublicStorageOnly();
  expect(create).not.toHaveBeenCalled(); expect(readVault()).toBeNull(); expect(login).not.toHaveBeenCalled(); expect(done).not.toHaveBeenCalled();
  verify(); fireEvent.click(screen.getByRole('button', { name: 'Save and Connect Wallet' }));
  await waitFor(() => expect(done).toHaveBeenCalledWith(vector.address));
  expect(walletProviderManager.getLoginIdentity().address).toBe(vector.address);
  expect(login).toHaveBeenCalledTimes(1);
  expect(getAuthToken()).toBe(`synthetic-login:${vector.address}`);
  expect(getSecureWallet().address).toBe(vector.address);
  assertPublicStorageOnly();
  expect((await unlockVault(password)).mnemonic).toBe(vector.mnemonic);
  const stored = JSON.stringify({ ...localStorage });
  expect(stored).not.toContain(vector.mnemonic); expect(stored).not.toContain(password);
});
it('wrong backup words and missing acknowledgement cannot save or connect', async () => {
  mount(); await prepare();
  fireEvent.click(screen.getByRole('button', { name: 'I have written down my words' }));
  fireEvent.change(screen.getByLabelText('Verify your backup'), { target: { value: vector.mnemonic } });
  expect(screen.getByRole('button', { name: 'Save and Connect Wallet' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Save and Connect Wallet' }));
  expect(readVault()).toBeNull(); expect(login).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.change(screen.getByLabelText('Verify your backup'), { target: { value: 'abandon '.repeat(12).trim() } });
  expect(screen.getByRole('button', { name: 'Save and Connect Wallet' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Save and Connect Wallet' }));
  expect(readVault()).toBeNull(); expect(login).not.toHaveBeenCalled(); expect(done).not.toHaveBeenCalled();
});
it('cancel discards generated words without persistence or activation', async () => {
  mount(); await prepare(); fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('list')).toBeNull(); expect(readVault()).toBeNull(); expect(getSecureWallet()).toBeNull(); expect(login).not.toHaveBeenCalled();
});
it('rejects an import with the right word count and wrong checksum', async () => {
  mount(); fireEvent.click(screen.getByRole('button', { name: 'Import Recovery Phrase' })); fillPassword();
  fireEvent.change(screen.getByLabelText('Recovery phrase'), { target: { value: 'abandon '.repeat(12).trim() } });
  fireEvent.click(screen.getByRole('button', { name: 'Review Backup' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('checksum'); expect(readVault()).toBeNull(); expect(login).not.toHaveBeenCalled();
});
it('authentication refusal keeps the encrypted backup but does not complete or retain an active wallet', async () => {
  login.mockRejectedValue(new Error('Synthetic login unavailable'));
  mount(); await prepare(); verify(); fireEvent.click(screen.getByRole('button', { name: 'Save and Connect Wallet' }));
  await screen.findByRole('button', { name: 'Unlock Wallet' });
  expect(done).not.toHaveBeenCalled(); expect(walletProviderManager.getActiveProvider()).toBeNull(); expect(getSecureWallet()).toBeNull();
  expect((await unlockVault(password)).address).toBe(vector.address);
});
it('a returning browser unlocks its real words and signing account with the vault password', async () => {
  await saveVault(vector.mnemonic, vector.address, password); mount();
  fireEvent.change(screen.getByLabelText('Browser password'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));
  await waitFor(() => expect(done).toHaveBeenCalledWith(vector.address)); expect(login).toHaveBeenCalledTimes(1);
  assertPublicStorageOnly();
});
it('a changed public vault address cannot be presented as the recovered signing address', async () => {
  await saveVault(vector.mnemonic, `0x${'1'.repeat(40)}`, password); mount();
  fireEvent.change(screen.getByLabelText('Browser password'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('does not match'); expect(login).not.toHaveBeenCalled(); expect(done).not.toHaveBeenCalled();
});

it('a wrong vault password never connects or completes', async () => {
  await saveVault(vector.mnemonic, vector.address, password); mount();
  fireEvent.change(screen.getByLabelText('Browser password'), { target: { value: 'synthetic-wrong-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Check your password');
  expect(login).not.toHaveBeenCalled(); expect(done).not.toHaveBeenCalled(); expect(getSecureWallet()).toBeNull();
});

it('retains the migration notice for password-salted legacy address metadata', () => {
  localStorage.setItem('wrfcoin_wallet', JSON.stringify({ type: 'created', address: `0x${'1'.repeat(40)}` }));
  mount();
  expect(screen.getByRole('note')).toHaveTextContent('12 words alone do NOT restore that address');
  expect(login).not.toHaveBeenCalled(); expect(done).not.toHaveBeenCalled();
});

const withoutVaultCrypto = async task => {
  Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
  try { await task(); }
  finally { Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true }); }
};

it.each([undefined, { getRandomValues: webcrypto.getRandomValues.bind(webcrypto) }])('an unsupported browser exposes no wallet creation, import or secret fields (%p)', async cryptoValue => {
  Object.defineProperty(globalThis, 'crypto', { value: cryptoValue, configurable: true });
  try {
    mount();
    expect(screen.getByRole('alert')).toHaveTextContent(VAULT_UNSUPPORTED_MESSAGE);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByLabelText(/password|recovery|backup/i)).toBeNull();
    expect(walletManager.generateNewMnemonic).not.toHaveBeenCalled();
    expect(readVault()).toBeNull(); expect(login).not.toHaveBeenCalled(); expect(done).not.toHaveBeenCalled();
  } finally { Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true }); }
});

it('an unsupported browser preserves a stored encrypted vault and offers no unlock fields', async () => {
  await saveVault(vector.mnemonic, vector.address, password);
  const before = localStorage.getItem('wrfcoin_wallet_vault_v1');
  await withoutVaultCrypto(async () => {
    mount();
    expect(screen.getByRole('alert')).toHaveTextContent(VAULT_UNSUPPORTED_MESSAGE);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByLabelText('Browser password')).toBeNull();
    expect(localStorage.getItem('wrfcoin_wallet_vault_v1')).toBe(before);
    expect(login).not.toHaveBeenCalled(); expect(done).not.toHaveBeenCalled();
  });
});

it('losing encryption support before generation never exposes recovery words', async () => {
  mount(); fireEvent.click(screen.getByRole('button', { name: 'Create New Wallet' })); fillPassword();
  await withoutVaultCrypto(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Generate Recovery Words' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(VAULT_UNSUPPORTED_MESSAGE);
    expect(screen.queryByRole('list', { name: 'Recovery words' })).toBeNull();
    expect(walletManager.generateNewMnemonic).not.toHaveBeenCalled();
    expect(readVault()).toBeNull(); expect(login).not.toHaveBeenCalled(); expect(done).not.toHaveBeenCalled();
  });
});

it('losing encryption support at backup confirmation refuses before wallet derivation', async () => {
  mount(); await prepare(); verify();
  const derive = jest.spyOn(walletManager, 'createWalletFromMnemonic');
  await withoutVaultCrypto(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save and Connect Wallet' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(VAULT_UNSUPPORTED_MESSAGE);
    expect(derive).not.toHaveBeenCalled(); expect(readVault()).toBeNull();
    expect(login).not.toHaveBeenCalled(); expect(done).not.toHaveBeenCalled();
  });
});

it('losing encryption support before unlock reports the unsupported message and preserves the vault', async () => {
  await saveVault(vector.mnemonic, vector.address, password); mount();
  const before = localStorage.getItem('wrfcoin_wallet_vault_v1');
  fireEvent.change(screen.getByLabelText('Browser password'), { target: { value: password } });
  await withoutVaultCrypto(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(VAULT_UNSUPPORTED_MESSAGE);
    expect(localStorage.getItem('wrfcoin_wallet_vault_v1')).toBe(before);
    expect(login).not.toHaveBeenCalled(); expect(done).not.toHaveBeenCalled();
  });
});

it('without Web Locks a supported encryption browser cannot create or import', () => {
  const restore = installWebLocks(undefined);
  try {
    mount();
    expect(screen.getByRole('alert')).toHaveTextContent(VAULT_UNSUPPORTED_MESSAGE);
    expect(screen.queryByRole('button')).toBeNull();
    expect(walletManager.generateNewMnemonic).not.toHaveBeenCalled();
    expect(readVault()).toBeNull(); expect(login).not.toHaveBeenCalled();
  } finally { restore(); }
});

it('an unsupported browser leaves the legacy record unread and renders the vault notice', async () => {
  const legacy = JSON.stringify({ type: 'created', address: 'synthetic-legacy-address' });
  localStorage.setItem('wrfcoin_wallet', legacy);
  const readLegacy = jest.spyOn(Storage.prototype, 'getItem');
  await withoutVaultCrypto(async () => {
    mount();
    expect(screen.getByRole('alert')).toHaveTextContent(VAULT_UNSUPPORTED_MESSAGE);
    expect(readLegacy.mock.calls.some(([key]) => key === 'wrfcoin_wallet')).toBe(false);
  });
  expect(localStorage.getItem('wrfcoin_wallet')).toBe(legacy);
});

it('a retained public session signs only after an explicit successful vault unlock', async () => {
  walletProviderManager.autoConnect.mockRestore();
  await saveVault(vector.mnemonic, vector.address, password);
  secureStorage.setSecureWallet({ address: vector.address, mnemonic: vector.mnemonic, passphrase: '' });
  secureStorage.setActiveProvider('custom');
  render(<PublicWalletSetupProvider><WebWalletSetup onComplete={done} /></PublicWalletSetupProvider>);
  await screen.findByRole('button', { name: 'Unlock Wallet' });
  expect(login).not.toHaveBeenCalled();
  expect(getAuthToken()).toBe('');
  expect(walletProviderManager.getLoginIdentity()).toBeNull();
  expect(sessionStorage.getItem('wrfcoin_wallet_secure')).toBeNull();
  fireEvent.change(screen.getByLabelText('Browser password'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));
  await waitFor(() => expect(done).toHaveBeenCalledWith(vector.address));
  expect(login).toHaveBeenCalledTimes(1);
  expect(walletProviderManager.getLoginIdentity().address).toBe(vector.address);
});

it('losing Web Locks after backup refuses before derivation or persistence', async () => {
  mount(); await prepare(); verify();
  const derive = jest.spyOn(walletManager, 'createWalletFromMnemonic');
  const restore = installWebLocks(undefined);
  try {
    fireEvent.click(screen.getByRole('button', { name: 'Save and Connect Wallet' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(VAULT_UNSUPPORTED_MESSAGE);
    expect(derive).not.toHaveBeenCalled(); expect(readVault()).toBeNull();
    expect(login).not.toHaveBeenCalled(); expect(done).not.toHaveBeenCalled();
  } finally { restore(); }
});

it.each(['create', 'import', 'unlock'])('%s reload cannot restore a signer or login without the vault password', async mode => {
  walletProviderManager.autoConnect.mockRestore();
  if (mode === 'unlock') await saveVault(vector.mnemonic, vector.address, password);
  render(<PublicWalletSetupProvider><WebWalletSetup onComplete={done} /></PublicWalletSetupProvider>);
  if (mode === 'unlock') {
    await screen.findByRole('button', { name: 'Unlock Wallet' });
    fireEvent.change(screen.getByLabelText('Browser password'), { target: { value: password } });
    fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));
  } else {
    await screen.findByRole('button', { name: 'Create New Wallet' });
    await prepare(mode); assertPublicStorageOnly(); verify();
    fireEvent.click(screen.getByRole('button', { name: 'Save and Connect Wallet' }));
  }
  await waitFor(() => expect(done).toHaveBeenCalledWith(vector.address));
  expect(login).toHaveBeenCalledTimes(1);
  assertPublicStorageOnly();
  // Model fresh process memory with the retained browser storage. Provider
  // disconnect itself clears the selector, so restore that public selector.
  cleanup(); await walletProviderManager.disconnect(); walletManager.lockWallet();
  secureStorage.setActiveProvider('custom'); login.mockClear(); clearAuthToken(); done.mockClear();
  const reloadConnect = jest.spyOn(walletProviderManager, 'autoConnect');
  render(<MemoryRouter><FirstPartyWalletProvider><OwnWalletAddress /></FirstPartyWalletProvider></MemoryRouter>);
  await screen.findByText('Create, import or unlock your wallet');
  await waitFor(() => expect(reloadConnect).toHaveBeenCalled());
  const restored = await reloadConnect.mock.results[0].value;
  expect(restored.receiveOnly).toBe(true);
  await waitFor(() => expect(walletProviderManager.getActiveProvider()).toBeNull());
  reloadConnect.mockRestore();
  expect(walletProviderManager.getLoginIdentity()).toBeNull();
  expect(login).not.toHaveBeenCalled();
  expect(screen.queryByLabelText('Your WRFCoin address')).toBeNull();
  assertPublicStorageOnly();
  cleanup();
  render(<PublicWalletSetupProvider><WebWalletSetup onComplete={done} /></PublicWalletSetupProvider>);
  await screen.findByRole('button', { name: 'Unlock Wallet' });
  expect(login).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Browser password'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));
  await waitFor(() => expect(done).toHaveBeenCalledWith(vector.address));
  expect(login).toHaveBeenCalledTimes(1); assertPublicStorageOnly();
}, 20_000);

it('same-tab wallet navigation preserves the explicitly unlocked signing identity', async () => {
  walletProviderManager.autoConnect.mockRestore();
  render(<PublicWalletSetupProvider><WebWalletSetup onComplete={done} /></PublicWalletSetupProvider>);
  await screen.findByRole('button', { name: 'Create New Wallet' });
  await prepare('import'); verify(); fireEvent.click(screen.getByRole('button', { name: 'Save and Connect Wallet' }));
  await waitFor(() => expect(done).toHaveBeenCalledWith(vector.address));
  expect(walletProviderManager.getLoginIdentity().address).toBe(vector.address);
  const provider = walletProviderManager.getActiveProvider();
  expect(provider.signingAccount).toBeNull();
  expect(provider.getWalletInfo()).toEqual({ address: vector.address });
  await expect(provider.signMessage('arbitrary')).rejects.toThrow('do not sign arbitrary');
  expect(provider.sendTransaction).toBeUndefined();
  assertPublicStorageOnly();
  // Route remount without a process reload: no disconnect or memory lock.
  cleanup();
  render(<MemoryRouter><FirstPartyWalletProvider><OwnWalletAddress /></FirstPartyWalletProvider></MemoryRouter>);
  expect(await screen.findByLabelText('Your WRFCoin address')).toHaveTextContent(vector.address);
  expect(walletProviderManager.getLoginIdentity().address).toBe(vector.address);
  assertPublicStorageOnly();
});

it.each(['lock', 'changed-public-address'])('a %s cannot resume an earlier in-memory signer', async reason => {
  walletProviderManager.autoConnect.mockRestore();
  await saveVault(vector.mnemonic, vector.address, password);
  render(<PublicWalletSetupProvider><WebWalletSetup onComplete={done} /></PublicWalletSetupProvider>);
  await screen.findByRole('button', { name: 'Unlock Wallet' });
  fireEvent.change(screen.getByLabelText('Browser password'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));
  await waitFor(() => expect(done).toHaveBeenCalledWith(vector.address));
  cleanup(); login.mockClear();
  if (reason === 'lock') walletManager.lockWallet();
  else secureStorage.setSecureWallet({ address: `0x${'1'.repeat(40)}`, publicKey: getSecureWallet().publicKey });
  const reconnect = jest.spyOn(walletProviderManager, 'autoConnect');
  render(<MemoryRouter><FirstPartyWalletProvider><OwnWalletAddress /></FirstPartyWalletProvider></MemoryRouter>);
  await waitFor(() => expect(reconnect).toHaveBeenCalled());
  expect((await reconnect.mock.results[0].value).receiveOnly).toBe(true);
  await waitFor(() => expect(walletProviderManager.getActiveProvider()).toBeNull());
  expect(walletProviderManager.getLoginIdentity()).toBeNull(); expect(login).not.toHaveBeenCalled();
  expect(screen.queryByLabelText('Your WRFCoin address')).toBeNull();
});

const vector24 = JSON.parse(readFileSync('contract-fixtures/wallet-key-scheme-vector-24.json', 'utf8'));

it.each([['default', 256, vector24], ['short', 128, vector]])('requests the %s phrase length and verifies the full backup', async (choice, bits, fixture) => {
  walletManager.generateNewMnemonic.mockResolvedValueOnce(fixture.mnemonic);
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Create New Wallet' }));
  if (bits === 128) fireEvent.click(screen.getByLabelText('Use 12 words instead'));
  fillPassword();
  fireEvent.click(screen.getByRole('button', { name: 'Generate Recovery Words' }));
  await screen.findByRole('list', { name: 'Recovery words' });
  expect(walletManager.generateNewMnemonic).toHaveBeenCalledWith(bits);
  expect(screen.getAllByRole('listitem')).toHaveLength(bits * 3 / 32);
  fireEvent.click(screen.getByRole('button', { name: 'I have written down my words' }));
  const verifyInput = screen.getByLabelText('Verify your backup');
  fireEvent.change(verifyInput, { target: { value: fixture.mnemonic.split(' ').slice(0,-1).join(' ') } });
  fireEvent.click(screen.getByRole('checkbox'));
  const save = screen.getByRole('button', { name: 'Save and Connect Wallet' });
  expect(save.disabled).toBe(true);
  expect(readVault()).toBeNull();
  fireEvent.change(verifyInput, { target: { value: fixture.mnemonic } });
  fireEvent.click(save);
  await waitFor(() => expect(done).toHaveBeenCalledWith(fixture.address));
  expect((await unlockVault(password)).mnemonic).toBe(fixture.mnemonic);
  expect(getSecureWallet().publicKey).toBe(fixture.ed25519_public_key_hex);
});

it('imports the shared 24-word wallet and reopens it with the same address', async () => {
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Import Recovery Phrase' }));
  fillPassword();
  fireEvent.change(screen.getByLabelText('Recovery phrase'), { target: { value: vector24.mnemonic } });
  fireEvent.click(screen.getByRole('button', { name: 'Review Backup' }));
  fireEvent.click(await screen.findByRole('button', { name: 'I have written down my words' }));
  fireEvent.change(screen.getByLabelText('Verify your backup'), { target: { value: vector24.mnemonic } });
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Save and Connect Wallet' }));
  await waitFor(() => expect(done).toHaveBeenCalledWith(vector24.address));
  expect(walletManager.generateNewMnemonic).not.toHaveBeenCalled();
  expect(JSON.stringify({ ...localStorage })).not.toContain(vector24.mnemonic);
  cleanup();
  await walletProviderManager.disconnect();
  walletManager.lockWallet();
  login.mockClear();
  done.mockClear();
  mount();
  fireEvent.change(screen.getByLabelText('Browser password'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));
  await waitFor(() => expect(done).toHaveBeenCalledWith(vector24.address));
});

// An earlier version of the site saved a wallet under localStorage['wrfcoin_wallet']. It can be the only copy.
describe('an old saved wallet record', () => {
  const OLD_KEY = 'wrfcoin_wallet';
  const RECORDS = {
    // Unusual spacing on purpose: the record must stay the same byte for byte.
    'without words': `{ "type": "created",  "address": "0x${'44'.repeat(20)}" }`,
    'with words': `{ "type":"imported", "address": "${vector24.address}",\n "mnemonic": "${vector24.mnemonic}" }`,
  };
  const kinds = Object.keys(RECORDS);
  const setup = async button => {
    render(<PublicWalletSetupProvider><WebWalletSetup onComplete={done} /></PublicWalletSetupProvider>);
    await screen.findByRole('button', { name: button });
  };
  const walletPage = async () => {
    const auto = jest.spyOn(walletProviderManager, 'autoConnect');
    render(<MemoryRouter><FirstPartyWalletProvider><OwnWalletAddress /></FirstPartyWalletProvider></MemoryRouter>);
    await waitFor(() => expect(auto).toHaveBeenCalled());
    await auto.mock.results[0].value;
    auto.mockRestore();
  };
  // A new tab: nothing in memory, an empty session storage, the same localStorage.
  const newTab = async () => {
    cleanup(); await walletProviderManager.disconnect(); walletManager.lockWallet(); clearAuthToken(); sessionStorage.clear();
  };
  const isUntouched = kind => expect(localStorage.getItem(OLD_KEY) === RECORDS[kind]).toBe(true);
  beforeEach(() => { walletProviderManager.autoConnect.mockRestore(); });

  it.each(kinds)('%s: opening setup, again and in new tabs, leaves it exactly as it was', async kind => {
    localStorage.setItem(OLD_KEY, RECORDS[kind]);
    for (let visit = 0; visit < 3; visit += 1) {
      await setup('Create New Wallet');
      const note = screen.getByRole('note');
      expect(note.textContent.includes('without a password')).toBe(kind === 'with words');
      // The Wallet page cannot protect every such record, so the note only says where it is.
      expect(note.textContent.includes('You can protect it')).toBe(false);
      expect(note.textContent.includes(vector24.mnemonic.split(' ').slice(0, 2).join(' '))).toBe(false);
      isUntouched(kind);
      cleanup();
      await setup('Create New Wallet');
      isUntouched(kind);
      await newTab();
    }
  });

  it.each(kinds.flatMap(kind => ['create', 'import', 'unlock'].map(how => [kind, how])))('%s: to %s another wallet keeps it', async (kind, how) => {
    localStorage.setItem(OLD_KEY, RECORDS[kind]);
    if (how === 'unlock') {
      await saveVault(vector.mnemonic, vector.address, password);
      await setup('Unlock Wallet');
      fireEvent.change(screen.getByLabelText('Browser password'), { target: { value: password } });
      fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));
    } else {
      await setup('Create New Wallet');
      await prepare(how); verify(); fireEvent.click(screen.getByRole('button', { name: 'Save and Connect Wallet' }));
    }
    await waitFor(() => expect(done).toHaveBeenCalledWith(vector.address));
    isUntouched(kind);
    // The tab goes on with the wallet just opened, not with the old one.
    expect(getSecureWallet().address).toBe(vector.address);
    cleanup();
    await walletPage();
    expect(walletProviderManager.getLoginIdentity().address).toBe(vector.address);
    await newTab();
    isUntouched(kind);
  });

  it('with words: a plain visit to the wallet page signs nobody in, now and in a new tab', async () => {
    localStorage.setItem(OLD_KEY, RECORDS['with words']);
    for (let visit = 0; visit < 2; visit += 1) {
      await walletPage();
      expect(login).not.toHaveBeenCalled();
      expect(walletProviderManager.getActiveProvider()).toBeNull();
      isUntouched('with words');
      await newTab();
    }
  });

  it('with words and the old "last used" marker: the first visit connects as before, a new tab does not', async () => {
    localStorage.setItem(OLD_KEY, RECORDS['with words']);
    localStorage.setItem('wrfcoin_active_provider', 'custom');
    login.mockResolvedValue({ token: 'synthetic-login-token' });
    await walletPage();
    await waitFor(() => expect(login).toHaveBeenCalledTimes(1));
    expect(login.mock.calls[0][0]).toBe(vector24.address);
    await newTab();
    await walletPage();
    expect(login).toHaveBeenCalledTimes(1);
    expect(walletProviderManager.getActiveProvider()).toBeNull();
  });

  it('this tab\'s own copy cannot be read: no wallet, never the old one in its place', async () => {
    localStorage.setItem(OLD_KEY, RECORDS['with words']);
    sessionStorage.setItem('wrfcoin_wallet_secure', '{broken');
    secureStorage.setActiveProvider('custom');
    expect(getSecureWallet() === null).toBe(true);
    await walletPage();
    expect(login).not.toHaveBeenCalled();
    expect(walletProviderManager.getActiveProvider()).toBeNull();
  });

  // An encrypted wallet and an old record with words: the old one must never become the session or the signer.
  const startUnlock = async () => {
    localStorage.setItem(OLD_KEY, RECORDS['with words']);
    await saveVault(vector.mnemonic, vector.address, password);
    await setup('Unlock Wallet');
    fireEvent.change(screen.getByLabelText('Browser password'), { target: { value: password } });
    fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));
    await waitFor(() => expect(login).toHaveBeenCalledTimes(1));
  };
  const oldNeverSignedIn = () => {
    expect(login.mock.calls.every(([address]) => address === vector.address)).toBe(true);
    expect(walletProviderManager.getLoginIdentity()?.address === vector24.address).toBe(false);
    isUntouched('with words');
  };
  // A reload: memory is gone, both storages stay, the "last used" marker too.
  const reload = async () => {
    const marker = sessionStorage.getItem('wrfcoin_active_provider');
    cleanup(); await walletProviderManager.disconnect(); walletManager.lockWallet(); clearAuthToken();
    if (marker) sessionStorage.setItem('wrfcoin_active_provider', marker);
  };

  it('the wallet page opened while the unlock still waits for its sign-in: not the old wallet', async () => {
    let answer;
    login.mockImplementation(() => new Promise(resolve => { answer = resolve; }));
    await startUnlock();
    await walletPage();
    oldNeverSignedIn();
    answer({ token: 'synthetic-login-token' });
    await waitFor(() => expect(done).toHaveBeenCalledWith(vector.address));
    oldNeverSignedIn();
  });

  it('a reload while the unlock still waits: nobody is signed in, on the first and on the next reload', async () => {
    login.mockImplementation(() => new Promise(() => {}));
    await startUnlock();
    for (let i = 0; i < 2; i += 1) {
      await reload();
      sessionStorage.setItem('wrfcoin_active_provider', 'custom');
      await walletPage();
      expect(login).toHaveBeenCalledTimes(1);
      expect(walletProviderManager.getActiveProvider()).toBeNull();
      oldNeverSignedIn();
    }
  });

  it('a refused sign-in, then a reload: nobody is signed in', async () => {
    login.mockRejectedValue(new Error('Synthetic login unavailable'));
    await startUnlock();
    await screen.findByRole('alert');
    await reload();
    sessionStorage.setItem('wrfcoin_active_provider', 'custom');
    await walletPage();
    expect(login).toHaveBeenCalledTimes(1);
    expect(walletProviderManager.getActiveProvider()).toBeNull();
    oldNeverSignedIn();
  });

  it('a damaged encrypted wallet counts as one: the old record is not used in its place', async () => {
    localStorage.setItem(OLD_KEY, RECORDS['with words']);
    localStorage.setItem('wrfcoin_wallet_vault_v1', '{broken');
    secureStorage.setActiveProvider('custom');
    await walletPage();
    expect(login).not.toHaveBeenCalled();
    expect(walletProviderManager.getActiveProvider()).toBeNull();
  });

  it('another wallet is held without an encrypted copy: the old record does not take its place', async () => {
    localStorage.setItem(OLD_KEY, RECORDS['with words']);
    const custom = walletProviderManager.getProvider('custom');
    await walletProviderManager.connect('custom', { walletData: { address: vector.address, mnemonic: vector.mnemonic } });
    await expect(custom.connect()).rejects.toThrow('No wallet found');
    expect(custom.getLoginIdentity().address).toBe(vector.address);
  });

  it('the old wallet itself, connected before, stays connected on the next page', async () => {
    localStorage.setItem(OLD_KEY, RECORDS['with words']);
    secureStorage.setActiveProvider('custom');
    login.mockResolvedValue({ token: 'synthetic-login-token' });
    for (let page = 0; page < 2; page += 1) {
      await walletPage();
      await waitFor(() => expect(walletProviderManager.getLoginIdentity()?.address === vector24.address).toBe(true));
      cleanup();
    }
  });

  it.each(kinds)('%s: opening setup copies nothing into the tab', async kind => {
    localStorage.setItem(OLD_KEY, RECORDS[kind]);
    await setup('Create New Wallet');
    expect(Object.keys({ ...sessionStorage })).toEqual([]);
  });

  // Before this fix the site moved the record into the tab. A tab left open since then may hold the only copy.
  describe('already moved into this tab by the site before', () => {
    const moved = kind => JSON.parse(RECORDS[kind]);
    it.each(kinds)('%s: opening setup keeps it under a unique kept key before clearing the tab', async kind => {
      secureStorage.setSecureWallet(moved(kind));
      expect(localStorage.getItem(OLD_KEY)).toBeNull();
      await setup('Create New Wallet');
      const kept = keptOldRecordKeys();
      expect(kept).toHaveLength(1);
      expect(localStorage.getItem(kept[0]) === JSON.stringify(moved(kind))).toBe(true);
      expect(sessionStorage.getItem('wrfcoin_wallet_secure')).toBeNull();
    });

    it.each(kinds)('%s: saving another wallet to the tab keeps it under a unique kept key first', kind => {
      secureStorage.setSecureWallet(moved(kind));
      secureStorage.setSecureWallet({ address: vector.address, publicKey: 'ab'.repeat(32) });
      const kept = keptOldRecordKeys();
      expect(kept).toHaveLength(1);
      expect(localStorage.getItem(kept[0]) === JSON.stringify(moved(kind))).toBe(true);
      expect(getSecureWallet().address).toBe(vector.address);
    });

    it('next to an encrypted wallet it signs nobody in either', async () => {
      await saveVault(vector.mnemonic, vector.address, password);
      secureStorage.setSecureWallet(moved('with words'));
      secureStorage.setActiveProvider('custom');
      await walletPage();
      expect(login).not.toHaveBeenCalled();
      expect(walletProviderManager.getActiveProvider()).toBeNull();
    });

    it.each(['imported', 'imported-mnemonic', 'imported-private'])('type "%s" without words: kept under a unique key, and nobody is signed in with it', async type => {
      const old = { type, address: `0x${'55'.repeat(20)}` };
      await saveVault(vector.mnemonic, vector.address, password);
      secureStorage.setSecureWallet(old);
      secureStorage.setActiveProvider('custom');
      await walletPage();
      expect(login).not.toHaveBeenCalled();
      expect(walletProviderManager.getActiveProvider()).toBeNull();
      cleanup();
      await setup('Unlock Wallet');
      const kept = keptOldRecordKeys();
      expect(kept.length).toBeGreaterThanOrEqual(1);
      expect(kept.every(k => localStorage.getItem(k) === JSON.stringify(old))).toBe(true);
      expect(walletLeftovers().map(item => [item.kind, item.address])).toEqual([['old', old.address]]);
      expect(sessionStorage.getItem('wrfcoin_wallet_secure')).toBeNull();
    });

    // A new field here could make today's wallet count as an old one (oldWalletRecord.ts).
    it('what an unlock writes to the tab is an address and a public key, and that wallet stays connected', async () => {
      await saveVault(vector.mnemonic, vector.address, password);
      await setup('Unlock Wallet');
      fireEvent.change(screen.getByLabelText('Browser password'), { target: { value: password } });
      fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));
      await waitFor(() => expect(done).toHaveBeenCalledWith(vector.address));
      const copy = getSecureWallet({ tabOnly: true });
      expect(Object.keys(copy).sort()).toEqual(['address', 'publicKey']);
      expect(isOldWalletRecord(copy)).toBe(false);
      cleanup();
      await walletPage();
      expect(walletProviderManager.getLoginIdentity().address).toBe(vector.address);
    });

    it('a record that is still in its place is never replaced by the tab\'s copy; both are kept and listed after setup and after a new connection', async () => {
      localStorage.setItem(OLD_KEY, RECORDS['without words']);
      secureStorage.setSecureWallet(moved('with words'));
      await setup('Create New Wallet');
      isUntouched('without words');
      const kept = keptOldRecordKeys();
      expect(kept).toHaveLength(1);
      expect(localStorage.getItem(kept[0])).toBe(JSON.stringify(moved('with words')));
      expect(sessionStorage.getItem('wrfcoin_wallet_secure')).toBeNull();
      expect(walletLeftovers().map(item => [item.name, item.address])).toEqual([
        [OLD_KEY, JSON.parse(RECORDS['without words']).address],
        [kept[0], vector24.address],
      ]);
      // The setup page shows the readable old-wallet notice because the kept record holds words.
      const notes = screen.getAllByRole('note').map(el => el.textContent);
      expect(notes.some(text => /without a password/.test(text))).toBe(true);
      // After a new connection to another wallet, both old records remain recoverable.
      await prepare('import'); verify(); fireEvent.click(screen.getByRole('button', { name: 'Save and Connect Wallet' }));
      await waitFor(() => expect(done).toHaveBeenCalledWith(vector.address));
      cleanup();
      await walletPage();
      expect(walletProviderManager.getLoginIdentity().address).toBe(vector.address);
      isUntouched('without words');
      expect(localStorage.getItem(kept[0])).toBe(JSON.stringify(moved('with words')));
    });

    it('three old records (wrfcoin_wallet, kept UUID, and tab copy) are all kept and identical repeats list once', async () => {
      const thirdKey = 'wrfcoin_wallet_kept_aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
      const third = { type: 'created', address: `0x${'66'.repeat(20)}` };
      secureStorage.setSecureWallet(moved('with words'));
      const tabPayload = sessionStorage.getItem('wrfcoin_wallet_secure');
      const tabSecret = sessionStorage.getItem('wrfcoin_wallet_session_secret');
      localStorage.setItem(OLD_KEY, RECORDS['without words']);
      localStorage.setItem(thirdKey, JSON.stringify(third));
      await setup('Create New Wallet');
      isUntouched('without words');
      expect(localStorage.getItem(thirdKey)).toBe(JSON.stringify(third));
      expect(walletLeftovers().map(item => item.address).sort()).toEqual([
        JSON.parse(RECORDS['without words']).address,
        third.address,
        vector24.address,
      ].sort());
      // Same record returned again (with its session secret) is deduplicated in the list.
      cleanup();
      sessionStorage.setItem('wrfcoin_wallet_session_secret', tabSecret);
      sessionStorage.setItem('wrfcoin_wallet_secure', tabPayload);
      await setup('Create New Wallet');
      expect(walletLeftovers().map(item => item.address).sort()).toEqual([
        JSON.parse(RECORDS['without words']).address,
        third.address,
        vector24.address,
      ].sort());
    });

    it('today\'s copy, address and public key only, is not written back', async () => {
      secureStorage.setSecureWallet({ address: vector.address, publicKey: 'ab'.repeat(32) });
      await setup('Create New Wallet');
      expect(localStorage.getItem(OLD_KEY)).toBeNull();
      expect(keptOldRecordKeys()).toEqual([]);
      expect(sessionStorage.getItem('wrfcoin_wallet_secure')).toBeNull();
    });

    it('old record in imported tab key: 5 connects and 5 failed setups leave at most one stored copy', async () => {
      secureStorage.setSecureImportedWallet(moved('with words'));
      for (let i = 0; i < 5; i += 1) {
        secureStorage.setSecureWallet({ address: vector.address, publicKey: `ab${i}` });
      }
      await saveVault(vector.mnemonic, vector.address, password);
      login.mockRejectedValue(new Error('synthetic login failure'));
      mount();
      for (let i = 0; i < 5; i += 1) {
        fireEvent.change(screen.getByLabelText('Browser password'), { target: { value: password } });
        fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));
        await screen.findByRole('alert');
      }
      expect(keptOldRecordKeys()).toHaveLength(1);
      expect(localStorage.getItem(keptOldRecordKeys()[0])).toBe(JSON.stringify(moved('with words')));
    }, 90_000);

    it('storage full: stops before rendering setup or writing a vault, keeps tab data and secret, and advises freeing space', async () => {
      secureStorage.setSecureWallet(moved('with words'));
      const secret = sessionStorage.getItem('wrfcoin_wallet_session_secret');
      storageWrites.mockImplementation(function set(key, value) {
        if (key.startsWith('wrfcoin_wallet_kept_')) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
        return realSetItem.call(this, key, value);
      });
      render(<PublicWalletSetupProvider><WebWalletSetup onComplete={done} /></PublicWalletSetupProvider>);
      expect((await screen.findByRole('alert')).textContent).toBe(secureStorage.TAB_STORAGE_FULL_MESSAGE);
      expect(screen.getByRole('alert').textContent).toMatch(/Free some browser storage and try again/);
      expect(screen.queryByRole('button', { name: 'Create New Wallet' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Import Recovery Phrase' })).toBeNull();
      expect(readVault()).toBeNull();
      expect(getSecureWallet()?.address === vector24.address).toBe(true);
      expect(sessionStorage.getItem('wrfcoin_wallet_session_secret')).toBe(secret);
    });

    it('storage full inside direct WebWalletSetup stops BEFORE saveVault writes anything', async () => {
      secureStorage.setSecureWallet(moved('with words'));
      mount();
      await prepare('import'); verify();
      storageWrites.mockImplementation(function set(key, value) {
        if (key.startsWith('wrfcoin_wallet_kept_')) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
        return realSetItem.call(this, key, value);
      });
      fireEvent.click(screen.getByRole('button', { name: 'Save and Connect Wallet' }));
      expect((await screen.findByRole('alert')).textContent).toBe(secureStorage.TAB_STORAGE_FULL_MESSAGE);
      expect(readVault()).toBeNull();
      expect(login).not.toHaveBeenCalled();
      expect(done).not.toHaveBeenCalled();
    });

    it.each([['corrupt', '{broken'], ['empty string', '']])('unreadable tab payload (%s): no setup form, no vault written, keeps data and secret', async (_label, bad) => {
      sessionStorage.setItem('wrfcoin_wallet_session_secret', 'wrfcoin_keep_me');
      sessionStorage.setItem('wrfcoin_wallet_secure', bad);
      render(<PublicWalletSetupProvider><WebWalletSetup onComplete={done} /></PublicWalletSetupProvider>);
      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toBe(secureStorage.TAB_UNREADABLE_MESSAGE);
      expect(alert.textContent).toMatch(/Leave this tab open/);
      expect(alert.textContent).toMatch(/new tab \(not a duplicate tab\)/);
      expect(alert.textContent).not.toMatch(/nothing was cleared/i);
      expect(alert.textContent).not.toMatch(/free some browser storage/i);
      expect(screen.queryByRole('button', { name: 'Create New Wallet' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Import Recovery Phrase' })).toBeNull();
      expect(readVault()).toBeNull();
      expect(sessionStorage.getItem('wrfcoin_wallet_secure')).toBe(bad);
      expect(sessionStorage.getItem('wrfcoin_wallet_session_secret')).toBe('wrfcoin_keep_me');

      // Direct WebWalletSetup mount also hides the form.
      cleanup();
      mount();
      expect((await screen.findByRole('alert')).textContent).toBe(secureStorage.TAB_UNREADABLE_MESSAGE);
      expect(screen.queryByRole('button', { name: 'Create New Wallet' })).toBeNull();
      expect(readVault()).toBeNull();
    });

    it('legacy mixed-case old wallet: save, consent delete, reload, setup unlock, and sign with its exact-case key', async () => {
      const mixed = `Abandon ${'abandon '.repeat(10)}ABOUT`;
      const legacy = deriveLegacyMixedCaseAccount(mixed);
      const record = { kind: 'old', name: OLD_KEY, address: legacy.address, raw: JSON.stringify({ type: 'imported', address: legacy.address, mnemonic: mixed }) };
      localStorage.setItem(OLD_KEY, record.raw);

      const opened = await saveAndOpenOldWallet(record, password, true);
      expect(await deleteSavedOldRecord(record, opened)).toBe(true);
      expect(localStorage.getItem(OLD_KEY)).toBeNull();

      // Reload: clear memory & tab storage, keep only the encrypted vault.
      await newTab();
      await setup('Unlock Wallet');
      fireEvent.change(screen.getByLabelText('Browser password'), { target: { value: password } });
      fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));

      await waitFor(() => expect(done).toHaveBeenCalledWith(legacy.address));
      expect(login).toHaveBeenCalledTimes(1);
      expect(login.mock.calls[0][0]).toBe(legacy.address);
      expect(login.mock.calls[0][1]).toBe(bytesToHex(legacy.publicKey));
      expect(walletProviderManager.getLoginIdentity().address).toBe(legacy.address);
      expect(getSecureWallet({ tabOnly: true })).toEqual({ address: legacy.address, publicKey: bytesToHex(legacy.publicKey) });
      legacy.destroy?.();
    });

    it('wrong address on unlock is refused even when mixed-case words are valid', async () => {
      const mixed = `Abandon ${'abandon '.repeat(10)}ABOUT`;
      const wrongAddress = `0x${'99'.repeat(20)}`;
      await saveVault(mixed, wrongAddress, password);
      await setup('Unlock Wallet');
      fireEvent.change(screen.getByLabelText('Browser password'), { target: { value: password } });
      fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));
      expect((await screen.findByRole('alert')).textContent).toMatch(/Unable to unlock|does not match/i);
      expect(login).not.toHaveBeenCalled();
      expect(done).not.toHaveBeenCalled();
    });
  });

  it('an old imported record is kept as well', () => {
    localStorage.setItem('wrfcoin_wallet_imported', '{ "a": 1 }');
    secureStorage.setSecureImportedWallet({ address: vector.address, publicKey: 'ab' });
    expect(localStorage.getItem('wrfcoin_wallet_imported')).toBe('{ "a": 1 }');
  });
});

// A saved wallet whose record is damaged: the words can bring it back, nothing is lost on the way, nothing is hidden.
describe('a saved wallet that cannot be read', () => {
  const KEY = 'wrfcoin_wallet_vault_v1';
  const OTHER = `0x${'77'.repeat(20)}`;
  const agree = () => fireEvent.click(screen.getByLabelText(/this wallet takes the place of the one that can't be read/));
  const save = () => screen.getByRole('button', { name: 'Save and Connect Wallet' });
  const copies = () => Object.keys({ ...localStorage }).filter(key => key.startsWith('wrfcoin_wallet_unreadable_'));
  let good;
  beforeAll(async () => { localStorage.clear(); await saveVault(vector.mnemonic, vector.address, password); good = localStorage.getItem(KEY); });
  const cut = () => good.slice(0, good.length >> 1);
  const noWords = () => { const record = JSON.parse(good); delete record.ct; return JSON.stringify(record); };
  const named = address => cut().replace(vector.address, address);
  const type = words => {
    fillPassword(); fireEvent.change(screen.getByLabelText('Recovery phrase'), { target: { value: words } });
    fireEvent.click(screen.getByRole('button', { name: 'Review Backup' }));
  };
  const typeBack = words => {
    fireEvent.click(screen.getByRole('button', { name: 'I have written down my words' }));
    fireEvent.change(screen.getByLabelText('Verify your backup'), { target: { value: words } });
    fireEvent.click(screen.getByLabelText(/I have stored my recovery words/));
  };
  const withWords = async (words = vector.mnemonic) => {
    fireEvent.click(screen.getByRole('button', { name: 'Bring it back with my recovery words' }));
    type(words); await screen.findByRole('heading', { name: 'Back up your recovery words' }); typeBack(words);
  };

  it.each([['not JSON', () => '{broken'], ['cut in half', cut], ['a part missing', noWords], ['empty', () => '']])('%s: said at once, with no Create or Import before the person decides', (_name, record) => {
    localStorage.setItem(KEY, record()); mount();
    expect(screen.getByRole('heading', { name: "A saved wallet is here but can't be read" })).toBeTruthy();
    for (const name of ['Create New Wallet', 'Import Recovery Phrase', 'Unlock Wallet']) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(localStorage.getItem(KEY)).toBe(record());
  });

  it('a wallet that is fine never shows any of this', async () => {
    localStorage.setItem(KEY, good); mount();
    expect(screen.getByRole('button', { name: 'Unlock Wallet' })).toBeTruthy();
    expect(screen.queryByText(/can't be read/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Recover this wallet from words' }));
    type(vector.mnemonic); await screen.findByRole('heading', { name: 'Back up your recovery words' }); typeBack(vector.mnemonic);
    expect(screen.queryByLabelText(/takes the place/)).toBeNull();
    expect(copies()).toEqual([]);
  });

  it.each([['not JSON', () => '{broken'], ['cut in half', cut], ['a part missing', noWords], ['empty', () => '']])('%s: the words bring it back, after the plain sentence, with the record kept as a copy', async (_name, record) => {
    localStorage.setItem(KEY, record()); mount(); await withWords();
    expect(save().disabled).toBe(true);
    expect(localStorage.getItem(KEY)).toBe(record());
    agree(); fireEvent.click(save());
    await waitFor(() => expect(done).toHaveBeenCalledWith(vector.address));
    expect(readVault().address).toBe(vector.address);
    await expect(unlockVault(password)).resolves.toMatchObject({ mnemonic: vector.mnemonic });
    expect(copies().map(name => localStorage.getItem(name))).toEqual([record()]);
  });

  it('words of another wallet: both addresses are named and asked again; Cancel leaves everything as it was', async () => {
    localStorage.setItem(KEY, named(OTHER)); mount(); await withWords(); agree(); fireEvent.click(save());
    const question = await screen.findByText('These words belong to a different wallet.');
    expect(question.parentElement.textContent).toContain(vector.address);
    expect(question.parentElement.textContent).toContain(OTHER);
    expect(login).not.toHaveBeenCalled(); expect(copies()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(localStorage.getItem(KEY)).toBe(named(OTHER));
    expect(screen.getByRole('heading', { name: "A saved wallet is here but can't be read" })).toBeTruthy();
    await withWords(); agree(); fireEvent.click(save());
    fireEvent.click(await screen.findByRole('button', { name: 'Use the wallet of my words anyway' }));
    await waitFor(() => expect(done).toHaveBeenCalledWith(vector.address));
    expect(copies().map(name => localStorage.getItem(name))).toEqual([named(OTHER)]);
  });

  it('without the words: a new wallet can be started, and the old record is kept', async () => {
    localStorage.setItem(KEY, named(OTHER)); mount();
    fireEvent.click(screen.getByRole('button', { name: 'I don’t have the words' }));
    expect(screen.getByText(/The damaged record is not deleted/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Start a new wallet' }));
    fillPassword(); fireEvent.click(screen.getByRole('button', { name: 'Generate Recovery Words' }));
    await screen.findByRole('heading', { name: 'Back up your recovery words' }); typeBack(vector.mnemonic);
    expect(screen.getByLabelText(/This is a new wallet with a new address/)).toBeTruthy();
    expect(save().disabled).toBe(true);
    agree(); fireEvent.click(save());
    await waitFor(() => expect(done).toHaveBeenCalledWith(vector.address));
    expect(copies().map(name => localStorage.getItem(name))).toEqual([named(OTHER)]);
  });

  it('a full disk: nothing is replaced, nobody is signed in, and it says why', async () => {
    localStorage.setItem(KEY, '{broken'); mount(); await withWords(); agree();
    const real = Storage.prototype.setItem; storageWrites.mockRestore();
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function set(key, value) {
      if (key.startsWith('wrfcoin_wallet_unreadable_')) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
      real.call(this, key, value);
    });
    fireEvent.click(save());
    expect((await screen.findByRole('alert')).textContent).toMatch(/could not be copied first.*Nothing was replaced/);
    expect(localStorage.getItem(KEY)).toBe('{broken'); expect(login).not.toHaveBeenCalled(); expect(done).not.toHaveBeenCalled();
  });

  it('another tab brought the wallet back meanwhile: that one stays', async () => {
    localStorage.setItem(KEY, '{broken'); mount(); await withWords(); agree();
    localStorage.setItem(KEY, good); fireEvent.click(save());
    expect((await screen.findByRole('alert')).textContent).toMatch(/can be read. Nothing was replaced/);
    expect(localStorage.getItem(KEY)).toBe(good); expect(login).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Unlock Wallet' })).toBeTruthy();
  });

  it('a wrong password also says what to do when the copy itself is damaged', async () => {
    localStorage.setItem(KEY, good); mount();
    fireEvent.change(screen.getByLabelText('Browser password'), { target: { value: 'not the password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Check your password\. If you are sure the password is right, the saved copy may be damaged/);
  });

  it('a full storage while opening the wallet is said in plain words', async () => {
    localStorage.setItem(KEY, good); mount();
    const real = Storage.prototype.setItem; storageWrites.mockRestore();
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function set(key, value) {
      if (key === 'wrfcoin_wallet_secure') throw Object.assign(new Error('Setting the value exceeded the quota.'), { name: 'QuotaExceededError' });
      real.call(this, key, value);
    });
    fireEvent.change(screen.getByLabelText('Browser password'), { target: { value: password } });
    fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/storage is full.*Open the site in a new tab/);
  });
});
