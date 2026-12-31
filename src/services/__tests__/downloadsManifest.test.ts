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
      ['invalid version in filename', { url: WIN_BASE.url.replace('0.14.0', 'badver') }],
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
      'https://github.com/wrfcoin/core4/blob/main/wrfcoin-node-0.14.0-g788d5b05-windows-x86_64-setup.exe',
      'https://github.com/wrfcoin/core4/releases/download/v888-windows-preview-14/wrfcoin-node-0.14.0-g788d5b05-windows-x86_64-setup.exe?download=1',
      'https://github.com:444/wrfcoin/core4/releases/download/v888-windows-preview-14/wrfcoin-node-0.14.0-g788d5b05-windows-x86_64-setup.exe',
      'https://github.com:443/wrfcoin/core4/releases/download/v888-windows-preview-14/wrfcoin-node-0.14.0-g788d5b05-windows-x86_64-setup.exe',
      'https://github.com/removed/../wrfcoin/core4/releases/download/v888-windows-preview-14/wrfcoin-node-0.14.0-g788d5b05-windows-x86_64-setup.exe',
      'https://github.com/./wrfcoin/core4/releases/download/v888-windows-preview-14/wrfcoin-node-0.14.0-g788d5b05-windows-x86_64-setup.exe',
      'https://GITHUB.COM/wrfcoin/core4/releases/download/v888-windows-preview-14/wrfcoin-node-0.14.0-g788d5b05-windows-x86_64-setup.exe',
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

// Synthetic output of infra/testnet/scripts/public_release.py build(..., published=True).
// The checkout paths are private inputs. The output has source repository/tag on each
// row, a separate distribution tag at the top level, and no distribution repo field.
const TOOL = JSON.parse(
  fs.readFileSync(new URL('./fixtures/public-release.json', import.meta.url), 'utf8'),
);
const [SOURCE, WINDOWS, ANDROID] = TOOL.artifacts;

describe('public release catalog compatibility', () => {
  const visible = (entry: Record<string, unknown>, release: unknown = TOOL.release) =>
    parseManifest({ release, artifacts: [entry] }).artifacts[0]?.published;

  it('accepts the release tool shape without treating the distribution tag as the source tag', () => {
    const entries = parseManifest(TOOL).artifacts;
    expect(entries.map(a => [a.id, a.repo, a.tag, a.published])).toEqual([
      ['node-source', 'wrfcoin/core4', 'core-r1', true],
      ['node-windows-x86_64', 'wrfcoin/core4', 'core-r1', true],
      ['android-apk', 'wrfcoin/mobile', 'v0.3.0', true],
    ]);
    expect(visible({ ...WINDOWS, repo: WINDOWS.repository })).toBe(true);
    expect(visible({ ...WINDOWS, url: WINDOWS.url.replace('/infra/', '/core4/') })).toBe(true);
    expect(visible({ ...ANDROID, url: ANDROID.url.replace('/infra/', '/mobile/') })).toBe(true);
    expect(describeManifestTrust(parseManifest(TOOL)).authenticity).toBe('unverified');
  });

  it('requires the exact full source tree commit and consistent source repository aliases', () => {
    expect(parseArtifact({ ...SOURCE, repository: undefined, repo: SOURCE.repository })?.published).toBe(true);
    for (const entry of [
      { ...SOURCE, url: SOURCE.url.slice(0, -1) },
      { ...SOURCE, url: SOURCE.url.replace(SOURCE.commit, ANDROID.commit) },
      { ...SOURCE, url: SOURCE.url.replace('/core4/', '/mobile/') },
      { ...SOURCE, commit: SOURCE.commit.toUpperCase() },
      { ...SOURCE, commit: SOURCE.commit.slice(0, 12) },
      { ...SOURCE, repo: 'wrfcoin/mobile' },
      { ...SOURCE, repository: 'wrfcoin/mobile', url: SOURCE.url.replace('/core4/', '/mobile/') },
      { ...SOURCE, repository: ' wrfcoin/core4' },
      { ...WINDOWS, repo: 'wrfcoin/mobile' },
      { ...WIN_BASE, repository: 'wrfcoin/infra' },
      { ...APK_BASE, repository: 'wrfcoin/core4' },
    ]) expect(visible(entry)).toBe(false);
  });

  it('binds tool files to the distribution URL while keeping legacy URL identity strict', () => {
    for (const row of [WINDOWS, ANDROID]) {
      for (const release of [null, '', ' bundle-7', 'Bundle-7', 'other', 7]) expect(visible(row, release)).toBe(false);
      expect(visible({ ...row, tag: null })).toBe(false);
      expect(visible({ ...row, commit: row.commit.slice(0, 12) })).toBe(false);
      expect(visible({ ...row, url: row.url.replace('/infra/', '/other/') })).toBe(false);
      expect(visible({ ...row, url: row.url.replace('bundle-7', row.tag) })).toBe(false);
    }
    expect(visible({ ...WIN_BASE, tag: 'different' }, WIN_BASE.tag)).toBe(false);
    expect(visible({ ...WIN_BASE, url: WIN_BASE.url.replace('/core4/', '/infra/') }, WIN_BASE.tag)).toBe(false);
  });

  it.each(['gzzzzzzzz', 'gA2C83BBC', 'ga2c83b', 'g', 'gBAD-g788d5b05'])(
    'rejects malformed Windows stamp %s instead of accepting it as a prerelease',
    stamp => {
      const url = WIN_BASE.url.replace('g788d5b05', stamp);
      expect(parseArtifact({ ...WIN_BASE, url })?.published).toBe(false);
    },
  );

  it('matches complete APK names or version tags, never substrings', () => {
    for (const [tag, name] of [['testnet-r2', 'testnet-r21'], ['a', 'anything'], ['r21', 'testnet-r21']]) {
      const url = `https://github.com/wrfcoin/mobile/releases/download/${tag}/wrfcoin-${name}.apk`;
      expect(parseArtifact({ ...ALT_APK, tag, url })?.published).toBe(false);
    }
    const url = 'https://github.com/wrfcoin/mobile/releases/download/v0.2.0/' + APK_BASE.url.split('/').pop();
    expect(parseArtifact({ ...APK_BASE, url })?.published).toBe(true);
    expect(parseArtifact({ ...APK_BASE, url: url.replace('v0.2.0', 'v0.1.5') })?.published).toBe(false);
    expect(visible({ ...ANDROID, tag: 'v0.1.5' })).toBe(false);
    expect(visible({ ...ANDROID, url: ANDROID.url.replace('bundle-7', 'v0.1.5') }, 'v0.1.5')).toBe(false);
  });
});
