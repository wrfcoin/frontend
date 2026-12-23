import { describe, expect, it } from '@jest/globals';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// frontend#374: the generic sign hooks were removed so a future caller cannot make an oracle of the wallet key.
describe('no generic signing surface on useWallet / useWalletConnection', () => {
  it.each(['src/contexts/WalletContext.jsx', 'src/hooks/useWalletConnection.js'])('%s exposes no signMessage/sign action', file => {
    const src = readFileSync(file, 'utf8');
    expect(src).not.toMatch(/const signMessage\b|signMessage:\s|^\s+signMessage,$|const sign = /m);
  });
});

// A transfer is posted only through postSignedTransfer, which waits for the wallet's last one (pendingSend.ts).
describe('one way to post a transfer', () => {
  const sources = readdirSync('src', { recursive: true })
    .map(file => join('src', file))
    .filter(file => /\.(jsx?|tsx?)$/.test(file) && !/__tests__|__mocks__|stories/.test(file))
    .map(file => [file, readFileSync(file, 'utf8')]);

  it('only the three send services post to a wallet send route, each through postSignedTransfer', () => {
    const posting = sources.filter(([, src]) => /\bpost\w*(?:<[^>]*>+)?\(\s*['"`](?:\/wallet)?\/send(?:-passkey)?['"`]/.test(src));
    expect(posting.map(([file]) => file).sort()).toEqual([
      'src/services/walletCrypto/deviceSession.ts',
      'src/services/walletCrypto/passkeySend.ts',
      'src/services/walletCrypto/vaultTransfer.ts',
    ]);
    for (const [file, src] of posting) expect([file, src.match(/postSignedTransfer\(\w+, \(\) => client\.post/g)?.length]).toEqual([file, 1]);
  });

  it('no wallet provider, context or hook sends', () => {
    expect(sources.filter(([, src]) => /\bsend(?:Signed)?Transaction\b/.test(src)).map(([file]) => file)).toEqual([]);
  });
});
