import fs from 'node:fs';
import {
  describeManifestTrust,
  parseArtifact,
  parseManifest,
} from '../downloadsManifest';

const SHIPPED = JSON.parse(
  fs.readFileSync(new URL('../../../public/downloads/manifest.json', import.meta.url), 'utf8'),
);

const WIN_BASE = SHIPPED.artifacts.find((a: { id: string }) => a.id === 'node-windows-x86_64');
const APK_BASE = SHIPPED.artifacts.find((a: { id: string }) => a.id === 'android-apk');
const ALT_APK = {
  id: 'android-apk',
  kind: 'file',
  url: 'https://github.com/wrfcoin/mobile/releases/download/testnet-r21/wrfcoin-testnet-r21.apk',
  size: 50532114,
  sha256: 'd2c1b0a9f8e7d6c5b4a3928170605f4e3d2c1b0a9f8e7d6c5b4a3928170605f4',
  signedBy: 'WRFCoin testnet release key',
  published: true,
};

describe('downloadsManifest identity checks', () => {
  it('accepts the current public manifest and legitimate alternate formats', () => {
    const parsed = parseManifest(SHIPPED);
    expect(parsed.artifacts.filter(a => a.published).map(a => a.id)).toEqual([
      'node-source',
      'android-apk',
      'cli-source',
      'node-windows-x86_64',
    ]);
    expect(parsed.artifacts.find(a => a.id === 'cli-linux-x86_64')?.published).toBe(false);

    const alt = parseArtifact(ALT_APK);
    expect(alt?.published).toBe(true);
    expect(alt?.sha256).toBe(ALT_APK.sha256);

    const altWithRepo = parseArtifact({ ...ALT_APK, repo: 'wrfcoin/mobile', tag: 'testnet-r21' });
    expect(altWithRepo?.published).toBe(true);
  });

  it('rejects mismatched Windows asset identity, version, repo, tag, commit, checksum, and size', () => {
    const cases: Array<[string, Record<string, unknown>]> = [
      ['wrong repo', { repo: 'wrfcoin/mobile' }],
      ['wrong kind git', { kind: 'git', url: null, size: null, sha256: null }],
      ['missing repo', { repo: null }],
      ['wrong url repo', { url: WIN_BASE.url.replace('/wrfcoin/core4/', '/wrfcoin/mobile/') }],
      ['tag mismatch', { tag: 'v888-windows-preview-99' }],
      ['missing tag', { tag: null }],
      ['commit mismatch vs filename', { commit: '0123456789abcdef0123456789abcdef01234567' }],
      ['missing commit', { commit: null }],
      ['wrong arch in filename', { url: WIN_BASE.url.replace('windows-x86_64', 'windows-arm64') }],
      ['wrong extension', { url: WIN_BASE.url.replace('.exe', '.zip') }],
      ['invalid version in filename', { url: WIN_BASE.url.replace('0.12.0', 'badver') }],
      ['uppercase sha256', { sha256: WIN_BASE.sha256.toUpperCase() }],
      ['padded sha256', { sha256: ` ${WIN_BASE.sha256} ` }],
      ['all-zero sha256', { sha256: '0'.repeat(64) }],
      ['repeated-char sha256', { sha256: 'a'.repeat(64) }],
      ['zero size', { size: 0 }],
      ['negative size', { size: -1 }],
      ['float size', { size: 14512701.5 }],
      ['missing size', { size: null }],
      ['string size', { size: '14512701' }],
      ['unsafe size', { size: Number.MAX_SAFE_INTEGER + 1 }],
    ];

    for (const [label, override] of cases) {
      const parsed = parseArtifact({ ...WIN_BASE, ...override });
      expect({ label, published: parsed?.published }).toEqual({ label, published: false });
    }
  });

  it('rejects mismatched Android asset identity, version, repo, tag, commit, checksum, and size', () => {
    const cases: Array<[string, Record<string, unknown>]> = [
      ['wrong repo', { repo: 'wrfcoin/core4' }],
      ['wrong kind git', { kind: 'git', url: null, size: null, sha256: null }],
      ['malformed padded tag', { tag: ' invalid ' }],
      ['empty tag', { tag: '' }],
      ['tag with slash', { tag: 'bad/tag' }],
      ['non-string tag', { tag: 123 }],
      ['wrong url repo', { url: ALT_APK.url.replace('/wrfcoin/mobile/', '/wrfcoin/core4/') }],
      ['tag mismatch on github url', { ...ALT_APK, tag: 'testnet-r99' }],
      ['filename tag mismatch on github url', { ...ALT_APK, url: ALT_APK.url.replace('wrfcoin-testnet-r21.apk', 'wrfcoin-testnet-r20.apk') }],
      ['commit mismatch vs filename', { commit: '0123456789abcdef0123456789abcdef01234567' }],
      ['missing commit for commit-stamped filename', { commit: null }],
      ['wrong extension', { url: APK_BASE.url.replace('.apk', '.exe') }],
      ['plus in filename', { url: APK_BASE.url.replace('-10-', '+10-') }],
      ['zero build number', { url: APK_BASE.url.replace('-10-', '-0-') }],
      ['uppercase sha256', { sha256: APK_BASE.sha256.toUpperCase() }],
      ['all-zero sha256', { sha256: '0'.repeat(64) }],
      ['repeated-char sha256', { sha256: 'f'.repeat(64) }],
      ['zero size', { size: 0 }],
      ['negative size', { size: -10 }],
      ['float size', { size: 123.4 }],
      ['missing size', { size: null }],
    ];

    for (const [label, override] of cases) {
      const base = label.includes('github') ? ALT_APK : APK_BASE;
      const parsed = parseArtifact({ ...base, ...override });
      expect({ label, published: parsed?.published }).toEqual({ label, published: false });
    }
  });

  it('requires canonical trusted URLs without queries, fragments, ports, encoding tricks, or non-release paths', () => {
    const badUrls = [
      `${APK_BASE.url}?x=1`,
      `${APK_BASE.url}#frag`,
      'https://wrfcoin.com:8443/downloads/wrfcoin-0.2.0-10-a2f3fb6f9c83.apk',
      'https://wrfcoin.com/api/wrfcoin-0.2.0-10-a2f3fb6f9c83.apk',
      'https://wrfcoin.com/downloads//wrfcoin-0.2.0-10-a2f3fb6f9c83.apk',
      'https://wrfcoin.com/downloads/%2e%2e/wrfcoin-0.2.0-10-a2f3fb6f9c83.apk',
      'https://wrfcoin.com/downloads/sub%2fwrfcoin-0.2.0-10-a2f3fb6f9c83.apk',
      '/downloads/a?x=1',
      '/downloads/a#frag',
      '/downloads/sub/wrfcoin-0.2.0-10-a2f3fb6f9c83.apk',
      'https://github.com/wrfcoin/core4/blob/main/wrfcoin-node-0.12.0-gf1fc7adb-windows-x86_64-setup.exe',
      'https://github.com/wrfcoin/core4/releases/download/v888-windows-preview-12/wrfcoin-node-0.12.0-gf1fc7adb-windows-x86_64-setup.exe?download=1',
      'https://github.com:444/wrfcoin/core4/releases/download/v888-windows-preview-12/wrfcoin-node-0.12.0-gf1fc7adb-windows-x86_64-setup.exe',
      'https://github.com:443/wrfcoin/core4/releases/download/v888-windows-preview-12/wrfcoin-node-0.12.0-gf1fc7adb-windows-x86_64-setup.exe',
      'https://github.com/removed/../wrfcoin/core4/releases/download/v888-windows-preview-12/wrfcoin-node-0.12.0-gf1fc7adb-windows-x86_64-setup.exe',
      'https://github.com/./wrfcoin/core4/releases/download/v888-windows-preview-12/wrfcoin-node-0.12.0-gf1fc7adb-windows-x86_64-setup.exe',
      'https://GITHUB.COM/wrfcoin/core4/releases/download/v888-windows-preview-12/wrfcoin-node-0.12.0-gf1fc7adb-windows-x86_64-setup.exe',
      'https://wrfcoin.com:443/downloads/wrfcoin-0.2.0-10-a2f3fb6f9c83.apk',
      'https://WRFCOIN.COM/downloads/wrfcoin-0.2.0-10-a2f3fb6f9c83.apk',
      'http://wrfcoin.com/downloads/wrfcoin-0.2.0-10-a2f3fb6f9c83.apk',
    ];
    for (const url of badUrls) {
      const base = url.includes('core4') ? WIN_BASE : APK_BASE;
      const parsed = parseArtifact({ ...base, url });
      expect({ url, published: parsed?.published }).toEqual({ url, published: false });
    }

    // Git entries reject non-canonical URLs and repo mismatch.
    expect(parseArtifact({
      id: 'node-source',
      kind: 'git',
      repo: 'wrfcoin/core4',
      url: 'https://github.com/wrfcoin/core4/blob/main/README.md',
      commit: '7b0d8e2ba966db82b4c41853d4a7ae29b41ba1c6',
      published: true,
    })?.published).toBe(false);

    expect(parseArtifact({
      id: 'node-source',
      kind: 'git',
      repo: 'wrfcoin/core4',
      url: 'https://github.com/wrfcoin/mobile',
      commit: '7b0d8e2ba966db82b4c41853d4a7ae29b41ba1c6',
      published: true,
    })?.published).toBe(false);
  });

  it('demotes ambiguous duplicate ids, URLs, filenames, and sha256 values', () => {
    // Duplicate id where entries conflict -> single unpublished entry.
    const dupId = parseManifest({
      artifacts: [
        WIN_BASE,
        { ...WIN_BASE, sha256: 'b'.repeat(63) + 'c' },
      ],
    });
    expect(dupId.artifacts).toHaveLength(1);
    expect(dupId.artifacts[0].id).toBe('node-windows-x86_64');
    expect(dupId.artifacts[0].published).toBe(false);
    expect(dupId.artifacts[0].sha256).toBeNull();

    // Two distinct ids sharing the same URL -> both demoted.
    const dupUrl = parseManifest({
      artifacts: [
        APK_BASE,
        {
          id: 'other-file',
          kind: 'file',
          url: APK_BASE.url,
          size: 123,
          sha256: '1234'.repeat(16),
          published: true,
        },
      ],
    });
    expect(dupUrl.artifacts.every(a => !a.published)).toBe(true);

    // Two distinct ids sharing the same filename on different hosts -> both demoted.
    const dupName = parseManifest({
      artifacts: [
        APK_BASE,
        {
          id: 'other-apk',
          kind: 'file',
          url: `https://www.wrfcoin.com/downloads/${APK_BASE.url.split('/').pop()}`,
          size: 123,
          sha256: '5678'.repeat(16),
          published: true,
        },
      ],
    });
    expect(dupName.artifacts.every(a => !a.published)).toBe(true);

    // Two distinct ids sharing the same sha256 -> both demoted.
    const dupSha = parseManifest({
      artifacts: [
        APK_BASE,
        {
          id: 'renamed-copy',
          kind: 'file',
          url: 'https://wrfcoin.com/downloads/renamed-copy.bin',
          size: APK_BASE.size,
          sha256: APK_BASE.sha256,
          published: true,
        },
      ],
    });
    expect(dupSha.artifacts.every(a => !a.published)).toBe(true);
  });

  it('distinguishes integrity format checks from authenticity without claiming verification', () => {
    const trust = describeManifestTrust(parseManifest(SHIPPED));
    expect(trust.integrity).toBe('checksum-format-only');
    expect(trust.authenticity).toBe('unverified');
    expect(trust.detachedSignature).toBe(false);
    expect(trust.trustAnchorConfigured).toBe(false);
    expect(trust.note.toLowerCase()).toContain('not authenticated');
  });
});
