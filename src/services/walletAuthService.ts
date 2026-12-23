import ApiError from '../utils/apiError';
import { ApiClient } from './apiClient/client';
import { clearAuthToken, setAuthToken } from './authTokenStore';
import { beforeWalletLogin, multiWalletSessionRule } from './walletSessionSwitch';
import { applyPendingReferralForWallet } from './referralAttribution';
import { sha3_256 } from '@noble/hashes/sha3.js';
import {
  ED25519_WALLET_LOGIN_DOMAIN,
  assertEd25519LoginChallenge,
  assertSessionKeyLoginChallenge,
  resolveEd25519LoginExpectations,
  type Ed25519LoginExpectations,
} from './walletCrypto/loginChallenge';
import {
  assertPasskey, bytesToHex, concat, framed, passkeyRecordAddress,
  type PasskeyAuthJson, type PasskeyCredentialRecord,
} from './walletCrypto/passkey';

export const WALLET_LOGIN_MESSAGE_PREFIX = 'WRFCoin wallet login nonce: ';
const REFRESH_SKEW_SECONDS = 60;
const MIN_REFRESH_DELAY_MS = 1_000;
/** Pause before a renewal that could not be checked is tried again; doubles each time up to the longest. */
const RENEWAL_RETRY_MS = 30_000;
const LONGEST_RENEWAL_RETRY_MS = 5 * 60_000;

/** The backend said no. A server fault, a busy server or a lost connection says nothing about the session. */
function endsSession(error: unknown): boolean {
  const status = error instanceof ApiError ? error.status : 0;
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

export interface WalletLoginResponse {
  address: string;
  jwt: string;
  refreshToken: string;
  expiresIn: number;
}

export type WalletSignMessage = (message: string) => Promise<string> | string;

export type WalletLoginScheme = 'evm' | 'ed25519' | 'session_key' | 'passkey';

/** Domain tag of the passkey login message (backend wallet-auth-service PASSKEY_WALLET_LOGIN_DOMAIN). */
export const PASSKEY_WALLET_LOGIN_DOMAIN = 'wrfcoin_wallet_login_passkey_v1';
/** Longest challenge lifetime this client signs for (the backend issues 5 minutes). */
const PASSKEY_LOGIN_MAX_TTL_MS = 10 * 60_000;

export interface PasskeyLoginFields {
  origin: string;
  chainId: string;
  network: string;
  address: string;
  nonce: string;
  issuedAt: string;
  expirationTime: string;
}

/** tag ‖ u32le-framed origin, chain id, network, address, nonce, issued-at, expiry (the backend's framing). */
export function passkeyLoginMessage(f: PasskeyLoginFields): Uint8Array {
  return concat(
    new TextEncoder().encode(PASSKEY_WALLET_LOGIN_DOMAIN),
    framed(f.origin), framed(f.chainId), framed(f.network), framed(f.address.toLowerCase()),
    framed(f.nonce), framed(f.issuedAt), framed(f.expirationTime),
  );
}

export type PasskeyAssert = (record: PasskeyCredentialRecord, challenge: Uint8Array) => Promise<PasskeyAuthJson>;

export { ED25519_WALLET_LOGIN_DOMAIN };

interface NonceResponse {
  nonce?: unknown;
  message?: unknown;
  issuedAt?: unknown;
  expirationTime?: unknown;
  scheme?: unknown;
  network?: unknown;
  chainId?: unknown;
  origin?: unknown;
}

interface WalletLoginChallenge {
  nonce: string;
  message?: string;
  scheme?: string;
}

interface LoginResponse {
  jwt?: unknown;
  refreshToken?: unknown;
  expiresIn?: unknown;
}

function normalizeEvmAddress(address: string): string {
  const normalized = address.trim();
  if (!/^0x[a-fA-F0-9]{40}$/.test(normalized)) {
    throw new Error('Wallet login requires a valid EVM address.');
  }
  return normalized;
}

function stripHexPrefix(value: string): string {
  return value.startsWith('0x') || value.startsWith('0X') ? value.slice(2) : value;
}

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/**
 * core4 chain address of an ed25519 public key:
 * 0x + hex(SHA3-256(pubkey)[..20]) (SHA3-256, not Keccak), lowercase.
 * Same derivation as firstPartyKeys.deriveAccount and the backend.
 */
export function ed25519PublicKeyToChainAddress(publicKeyHex: string): string {
  const key = stripHexPrefix(publicKeyHex.trim()).toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(key)) {
    throw new Error('ed25519 login requires a 32-byte public key in hex.');
  }
  const digest = sha3_256(hexToBytes(key)).slice(0, 20);
  return `0x${Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')}`;
}

function readRequiredString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`Wallet login response did not include ${field}.`);
  }
  return value.trim();
}

export function buildWalletLoginMessage(nonce: string): string {
  return `${WALLET_LOGIN_MESSAGE_PREFIX}${nonce}`;
}

/** A login or refresh answered after the session it belonged to had ended; its token is not stored. */
export class StaleWalletSessionError extends Error {
  constructor() {
    super('The wallet session changed while signing in. Nothing was stored.');
    this.name = 'StaleWalletSessionError';
  }
}

export class WalletAuthService {
  private readonly client: ApiClient;

  private refreshToken = '';

  private currentAddress = '';

  private refreshTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Counts session ends (sign-out, a switch to another wallet, a failed refresh). In a multi-wallet build a
   * login or refresh that started before the last one must not store its token afterwards: a late answer
   * for the old wallet would otherwise undo the switch.
   */
  private epoch = 0;

  constructor(apiBaseUrl: string = '/api') {
    this.client = new ApiClient({ baseUrl: apiBaseUrl });
  }

  private clearRefreshTimer(): void {
    if (this.refreshTimer) {
      clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  private getRefreshDelayMs(expiresIn: number): number {
    const refreshAfterSeconds =
      expiresIn > REFRESH_SKEW_SECONDS * 2
        ? expiresIn - REFRESH_SKEW_SECONDS
        : expiresIn * 0.8;

    return Math.max(MIN_REFRESH_DELAY_MS, Math.floor(refreshAfterSeconds * 1000));
  }

  private scheduleRefresh(expiresIn: number): void {
    this.renewAfter(this.getRefreshDelayMs(expiresIn), RENEWAL_RETRY_MS);
  }

  private renewAfter(delayMs: number, retryMs: number): void {
    this.clearRefreshTimer();
    this.refreshTimer = setTimeout(() => {
      void this.refreshAccessToken().catch(error => {
        // A refresh overtaken by a sign-out or a switch has nothing of its own left to clear.
        if (error instanceof StaleWalletSessionError) return;
        if (endsSession(error)) this.clearSession();
        else this.renewAfter(retryMs, Math.min(retryMs * 2, LONGEST_RENEWAL_RETRY_MS));
      });
    }, delayMs);
    (this.refreshTimer as unknown as { unref?: () => void }).unref?.();
  }

  private storeTokenResponse(
    address: string,
    response: LoginResponse,
    startedAt: number = this.epoch,
  ): WalletLoginResponse {
    if (startedAt !== this.epoch && multiWalletSessionRule()) throw new StaleWalletSessionError();
    const jwt = readRequiredString(response?.jwt, 'jwt');
    const refreshToken = readRequiredString(response?.refreshToken, 'refreshToken');
    const expiresIn = Number(response?.expiresIn);

    if (!Number.isFinite(expiresIn) || expiresIn <= 0) {
      throw new Error('Wallet login response did not include a valid expiresIn.');
    }

    const next = normalizeEvmAddress(address);
    // A login that replaces another wallet's session ends that session too: anything still in flight for
    // the old wallet (its refresh, a silent sign-in) is now stale, exactly as after a sign-out.
    if (this.currentAddress && this.currentAddress.toLowerCase() !== next.toLowerCase()) this.epoch += 1;
    this.currentAddress = next;
    this.refreshToken = refreshToken;
    setAuthToken(jwt);
    this.scheduleRefresh(expiresIn);

    return {
      address: this.currentAddress,
      jwt,
      refreshToken,
      expiresIn,
    };
  }

  async requestNonce(
    address: string,
    scheme: WalletLoginScheme = 'evm',
    sessionPublicKey?: string,
  ): Promise<WalletLoginChallenge> {
    if (scheme === 'session_key') {
      const owner = normalizeEvmAddress(address).toLowerCase();
      const key = stripHexPrefix(readRequiredString(sessionPublicKey, 'session public key')).toLowerCase();
      const response = await this.client.get<NonceResponse>(
        `/auth/nonce/${encodeURIComponent(owner)}?scheme=session_key&session_public_key=${encodeURIComponent(key)}`,
      );
      return {
        nonce: readRequiredString(response?.nonce, 'nonce'),
        message: readRequiredString(response?.message, 'message'),
        scheme: typeof response?.scheme === 'string' ? response.scheme : undefined,
      };
    }
    const isEd25519 = scheme === 'ed25519';
    // ed25519 chain addresses carry no EIP-55 checksum; the backend binds the
    // challenge and the JWT sub to the lowercase address.
    const normalizedAddress = isEd25519
      ? normalizeEvmAddress(address).toLowerCase()
      : normalizeEvmAddress(address);
    const response = await this.client.get<NonceResponse>(
      `/auth/nonce/${encodeURIComponent(normalizedAddress)}${isEd25519 ? '?scheme=ed25519' : ''}`,
    );

    const nonce = readRequiredString(response?.nonce, 'nonce');
    const message =
      response?.message === undefined
        ? undefined
        : readRequiredString(response.message, 'message');
    const challengeScheme =
      typeof response?.scheme === 'string' ? response.scheme : undefined;

    return { nonce, message, scheme: challengeScheme };
  }

  async loginWithSignature(params: {
    address: string;
    signature: string;
    nonce: string;
    scheme?: WalletLoginScheme;
    pubkey?: string;
  }, startedAt: number = this.epoch): Promise<WalletLoginResponse> {
    const isEd25519 = params.scheme === 'ed25519' || params.scheme === 'session_key';
    const address = isEd25519
      ? normalizeEvmAddress(params.address).toLowerCase()
      : normalizeEvmAddress(params.address);
    const signature = readRequiredString(params.signature, 'signature');
    const nonce = readRequiredString(params.nonce, 'nonce');

    // The EVM body is unchanged byte for byte; ed25519 adds scheme + pubkey.
    const body = isEd25519
      ? {
        scheme: params.scheme,
        address,
        pubkey: readRequiredString(params.pubkey, 'pubkey'),
        signature,
        nonce,
      }
      : { address, signature, nonce };

    const response = await this.client.post<LoginResponse>('/auth/wallet-login', body);

    const session = this.storeTokenResponse(address, response, startedAt);
    // All callers, including station onboarding, share this login transition.
    // Optional attribution never holds up the newly authenticated session.
    void applyPendingReferralForWallet(session.address).catch(() => {});
    return session;
  }

  /**
   * First-party ed25519 wallet login (backend#1205). Signs the UTF-8 bytes of
   * the exact server-issued challenge, and only after checking that it is a
   * login challenge (domain line, this account's address, the expected origin,
   * chain and network, the issued nonce). There is deliberately NO fallback to
   * a locally built message, and nothing else is ever handed to `sign`: the
   * same key authorizes transfers, so a backend that returns anything but a
   * valid challenge gets no signature (backend#1208 review, finding 2).
   *
   * `sign` must be a dedicated login signer (CustomWalletProvider
   * .signLoginChallenge), which re-validates independently; never the
   * provider's generic signMessage.
   */
  async loginWithEd25519(
    address: string,
    publicKeyHex: string,
    sign: WalletSignMessage,
    expectations?: Ed25519LoginExpectations,
  ): Promise<WalletLoginResponse> {
    const startedAt = this.epoch;
    const normalizedAddress = normalizeEvmAddress(address).toLowerCase();
    const pubkey = stripHexPrefix(readRequiredString(publicKeyHex, 'pubkey')).toLowerCase();
    if (ed25519PublicKeyToChainAddress(pubkey) !== normalizedAddress) {
      throw new Error('ed25519 public key does not match the wallet address.');
    }
    const expected = expectations
      ? { ...expectations, address: normalizedAddress }
      : resolveEd25519LoginExpectations(normalizedAddress);

    const challenge = await this.requestNonce(normalizedAddress, 'ed25519');
    if (challenge.scheme !== 'ed25519') {
      throw new Error('Wallet login challenge is not an ed25519 challenge.');
    }
    if (typeof challenge.message !== 'string' || !challenge.message) {
      throw new Error('Wallet login response did not include message.');
    }
    const message = assertEd25519LoginChallenge(challenge.message, {
      ...expected,
      nonce: challenge.nonce,
    });

    const signature = await sign(message);

    return this.loginWithSignature({
      scheme: 'ed25519',
      address: normalizedAddress,
      pubkey,
      signature,
      nonce: challenge.nonce,
    }, startedAt);
  }

  /**
   * Sign in for `ownerAddress` with a device session key, without the
   * recovery phrase. The device key signs only a validated session_key login
   * challenge that names this owner, this origin/chain/network and this exact
   * device key. The backend then requires the node to list the key as active
   * with wallet_login; the JWT subject is the owner address.
   */
  async loginWithSessionKey(
    ownerAddress: string,
    sessionPublicKeyHex: string,
    sign: (message: Uint8Array) => Promise<Uint8Array> | Uint8Array,
    expectations?: Omit<Ed25519LoginExpectations, 'address'>,
  ): Promise<WalletLoginResponse> {
    const startedAt = this.epoch;
    const owner = normalizeEvmAddress(ownerAddress).toLowerCase();
    const sessionPublicKey = stripHexPrefix(readRequiredString(sessionPublicKeyHex, 'pubkey')).toLowerCase();
    const expected = expectations
      ? { ...expectations, address: owner }
      : resolveEd25519LoginExpectations(owner);
    const challenge = await this.requestNonce(owner, 'session_key', sessionPublicKey);
    if (challenge.scheme !== 'session_key') {
      throw new Error('Wallet login challenge is not a session_key challenge.');
    }
    const message = assertSessionKeyLoginChallenge(challenge.message, {
      ...expected,
      nonce: challenge.nonce,
      sessionPublicKey,
    });
    const signature = await sign(new TextEncoder().encode(message));
    return this.loginWithSignature({
      scheme: 'session_key',
      address: owner,
      pubkey: sessionPublicKey,
      signature: Array.from(signature, b => b.toString(16).padStart(2, '0')).join(''),
      nonce: challenge.nonce,
    }, startedAt);
  }

  /**
   * Passkey wallet login (backend scheme `passkey`). The passkey signs SHA3-256 of a login message this
   * client builds itself from the server's fields, and only after checking those fields name this
   * passkey's address and the expected origin, chain and network, with a short unexpired window. If the
   * server also sent the message bytes, they must match. The assertion's domain tag keeps it from ever
   * authorizing a transfer or anything else.
   */
  async loginWithPasskey(
    record: PasskeyCredentialRecord,
    expectations?: Omit<Ed25519LoginExpectations, 'address'>,
    assert: PasskeyAssert = assertPasskey,
  ): Promise<WalletLoginResponse> {
    const address = passkeyRecordAddress(record).toLowerCase();
    const expected = expectations
      ? { ...expectations, address }
      : resolveEd25519LoginExpectations(address);
    const response = await this.client.get<NonceResponse>(
      `/auth/nonce/${encodeURIComponent(address)}?scheme=passkey`,
    );
    const nonce = readRequiredString(response?.nonce, 'nonce');
    const issuedAt = readRequiredString(response?.issuedAt, 'issuedAt');
    const expirationTime = readRequiredString(response?.expirationTime, 'expirationTime');
    const issuedMs = Date.parse(issuedAt);
    const expiresMs = Date.parse(expirationTime);
    if (
      response?.scheme !== 'passkey' ||
      response?.network !== expected.network ||
      String(response?.chainId) !== expected.chainId ||
      (response?.origin !== undefined && response.origin !== expected.origin) ||
      !/^[0-9a-f]{64}$/.test(nonce) ||
      !Number.isFinite(issuedMs) || !Number.isFinite(expiresMs) ||
      expiresMs <= issuedMs || expiresMs - issuedMs > PASSKEY_LOGIN_MAX_TTL_MS ||
      expiresMs <= Date.now()
    ) {
      throw new Error('Wallet login challenge is not a valid passkey challenge.');
    }
    const message = passkeyLoginMessage({
      origin: expected.origin, chainId: expected.chainId, network: expected.network,
      address, nonce, issuedAt, expirationTime,
    });
    if (response?.message !== undefined && response.message !== bytesToHex(message)) {
      throw new Error('Wallet login challenge is not a valid passkey challenge.');
    }
    const passkeyAuth = await assert(record, sha3_256(message));
    // One session, one wallet (multi-wallet builds): a wallet unlocked in this tab is locked and the old
    // session dropped before the passkey's session exists. After the prompt, so a cancelled prompt changes
    // nothing; if the post below then fails, nobody is signed in (fail-safe), never the old wallet.
    if (await beforeWalletLogin(address)) this.clearSession();
    // From here on: a sign-out while the post is in flight must win, so its answer is then not stored.
    const startedAt = this.epoch;
    const login = await this.client.post<LoginResponse>('/auth/wallet-login', {
      scheme: 'passkey',
      address,
      nonce,
      passkey_auth: passkeyAuth,
    });
    const session = this.storeTokenResponse(address, login, startedAt);
    void applyPendingReferralForWallet(session.address).catch(() => {});
    return session;
  }

  async loginWithSigner(
    address: string,
    signMessage: WalletSignMessage,
  ): Promise<WalletLoginResponse> {
    const startedAt = this.epoch;
    const normalizedAddress = normalizeEvmAddress(address);
    const challenge = await this.requestNonce(normalizedAddress);
    // During the serialized rollout the new frontend can still authenticate
    // against the old backend. Once the backend starts returning a domain-bound
    // challenge, its exact server-issued text is what the wallet signs.
    const signature = await signMessage(
      challenge.message ?? buildWalletLoginMessage(challenge.nonce),
    );

    return this.loginWithSignature({
      address: normalizedAddress,
      signature,
      nonce: challenge.nonce,
    }, startedAt);
  }

  async refreshAccessToken(): Promise<WalletLoginResponse> {
    const startedAt = this.epoch;
    const refreshToken = readRequiredString(this.refreshToken, 'refreshToken');
    const address = normalizeEvmAddress(this.currentAddress);
    const response = await this.client.post<LoginResponse>('/auth/refresh', {
      refreshToken,
    });

    return this.storeTokenResponse(address, response, startedAt);
  }

  clearSession(): void {
    this.epoch += 1;
    this.clearRefreshTimer();
    this.refreshToken = '';
    this.currentAddress = '';
    clearAuthToken();
  }
}

export const walletAuthService = new WalletAuthService();

export function loginWalletWithSigner(
  address: string,
  signMessage: WalletSignMessage,
): Promise<WalletLoginResponse> {
  return walletAuthService.loginWithSigner(address, signMessage);
}

export function loginWalletWithEd25519(
  address: string,
  publicKeyHex: string,
  sign: WalletSignMessage,
  expectations?: Ed25519LoginExpectations,
): Promise<WalletLoginResponse> {
  return walletAuthService.loginWithEd25519(address, publicKeyHex, sign, expectations);
}

export function clearWalletAuthSession(): void {
  walletAuthService.clearSession();
}
