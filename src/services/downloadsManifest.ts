/**
 * Release manifest for the public Downloads page (frontend#574).
 *
 * The page renders every version, file name, size, hash and source commit from
 * `GET /downloads/manifest.json` on this origin (a static file until the release
 * step publishes a signed one, see infra#1341). The parser is the only way an
 * artifact becomes "published": an entry counts as published when it says so
 * AND carries the fields a visitor can verify (a full SHA-256 for a file, a
 * commit for a source tree) with consistent asset identity, repository, tag,
 * canonical trusted URL, and unambiguous uniqueness across the manifest.
 *
 * IMPORTANT — Integrity vs. authenticity:
 * This parser checks format, URL canonicalization, cross-field consistency, and
 * digest presence only. The current public manifest has NO detached signature
 * and NO configured trust anchor. `signedBy` is unverified self-reported text.
 * Passing this parser never proves cryptographic authenticity or publisher identity.
 */

export const DOWNLOADS_MANIFEST_PATH = '/downloads/manifest.json';

export type ArtifactKind = 'git' | 'file';

export interface DownloadArtifact {
  id: string;
  kind: ArtifactKind;
  /** Download URL (file) or repository URL (git); null until published. */
  url: string | null;
  /** Size in bytes (file). */
  size: number | null;
  /** Lowercase hex SHA-256 of the file; present only when published and well-formed. */
  sha256: string | null;
  /** Source commit (git, or the commit a file was built from). */
  commit: string | null;
  /** Source tag. The manifest release identifies the distribution. */
  tag: string | null;
  /** owner/name of the source repository (git, or source repository for a file). */
  repo: string | null;
  /** Self-reported signer description (unverified text; not a cryptographic signature). */
  signedBy: string | null;
  published: boolean;
}

export interface DownloadsManifest {
  generated: string | null;
  release: string | null;
  artifacts: DownloadArtifact[];
}

export interface ManifestTrustStatus {
  integrity: 'checksum-format-only';
  authenticity: 'unverified';
  detachedSignature: false;
  trustAnchorConfigured: false;
  note: string;
}

export type ManifestOutcome =
  | { kind: 'ok'; manifest: DownloadsManifest }
  | { kind: 'error' };

export const SHA256_RE = /^[0-9a-f]{64}$/;
const COMMIT_RE = /^[0-9a-f]{7,40}$/;
const TAG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const FILE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/;
const GH_FILE_PATH_RE = /^\/wrfcoin\/([A-Za-z0-9._-]+)\/releases\/download\/([A-Za-z0-9][A-Za-z0-9._-]*)\/([A-Za-z0-9][A-Za-z0-9._+-]*)$/;
const REPO_RE = /^wrfcoin\/[A-Za-z0-9][A-Za-z0-9._-]*$/;
const GH_GIT_PATH_RE = /^\/wrfcoin\/([A-Za-z0-9][A-Za-z0-9._-]*)(?:\/tree\/([0-9a-f]{40}))?$/;
const WIN_FILE_COMMIT_RE = /^wrfcoin-node-([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.]+)?)-g([0-9a-f]{7,40})-windows-x86_64-setup\.exe$/;
const WIN_FILE_PLAIN_RE = /^wrfcoin-node-([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.]+)?)-windows-x86_64-setup\.exe$/;
const APK_FILE_RE = /^wrfcoin-[A-Za-z0-9._-]+\.apk$/;
const APK_COMMIT_FILE_RE = /^wrfcoin-([0-9]+\.[0-9]+\.[0-9]+)-([0-9]+)-([0-9a-f]{7,40})\.apk$/;
const ENCODED_TRICK_RE = /%2e|%2f|%5c|%00/i;
const CONTROL_CHAR_RE = /[\r\n\0]/;
const TRUSTED_DOWNLOAD_HOSTS = new Set(['wrfcoin.com', 'www.wrfcoin.com']);
const WINDOWS_NODE_ID = 'node-windows-x86_64';
const ANDROID_APK_ID = 'android-apk';

interface ParsedCanonicalUrl {
  url: string;
  host: string;
  repo: string | null;
  tag: string | null;
  fileName: string | null;
  treeCommit?: string;
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function exactStr(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0) return null;
  if (value.trim() !== value || CONTROL_CHAR_RE.test(value)) return null;
  return value;
}

function nonPlaceholderHex(hex: string): boolean {
  return hex.length > 0 && new Set(hex).size > 1;
}

function int(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function posInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

function parseCanonicalUrl(raw: unknown, kind: ArtifactKind): ParsedCanonicalUrl | null {
  const rawUrl = exactStr(raw);
  if (!rawUrl) return null;
  if (rawUrl.includes('\\') || rawUrl.includes('?') || rawUrl.includes('#') || ENCODED_TRICK_RE.test(rawUrl)) {
    return null;
  }
  if (rawUrl.includes('/../') || rawUrl.includes('/./') || rawUrl.endsWith('/..') || rawUrl.endsWith('/.')) {
    return null;
  }
  if (rawUrl.startsWith('/')) {
    if (kind !== 'file' || rawUrl.startsWith('//') || !rawUrl.startsWith('/downloads/')) return null;
    const rest = rawUrl.slice('/downloads/'.length);
    if (!FILE_NAME_RE.test(rest) || rest === '..' || rest.includes('/')) return null;
    return { url: rawUrl, host: 'same-origin', repo: null, tag: null, fileName: rest };
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password || parsed.port !== '' || parsed.search || parsed.hash) return null;
    if (rawUrl !== parsed.toString()) return null;
    const host = parsed.hostname.toLowerCase();
    const pathname = parsed.pathname;
    if (pathname.includes('//') || pathname.split('/').some(seg => seg === '..' || seg === '.')) return null;
    if (kind === 'file') {
      if (TRUSTED_DOWNLOAD_HOSTS.has(host)) {
        if (!pathname.startsWith('/downloads/')) return null;
        const fileName = pathname.slice('/downloads/'.length);
        if (!FILE_NAME_RE.test(fileName) || fileName.includes('/')) return null;
        return { url: parsed.toString(), host, repo: null, tag: null, fileName };
      }
      if (host === 'github.com') {
        const match = GH_FILE_PATH_RE.exec(pathname);
        if (!match) return null;
        const [, repoName, tag, fileName] = match;
        return { url: parsed.toString(), host, repo: `wrfcoin/${repoName}`, tag, fileName };
      }
      return null;
    }
    if (host !== 'github.com') return null;
    const match = GH_GIT_PATH_RE.exec(pathname);
    if (!match) return null;
    return { url: parsed.toString(), host, repo: `wrfcoin/${match[1]}`, tag: null, fileName: null, treeCommit: match[2] };
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function demoteArtifact(artifact: DownloadArtifact): DownloadArtifact {
  return {
    id: artifact.id,
    kind: artifact.kind,
    url: artifact.kind === 'git' ? artifact.url : null,
    size: null,
    sha256: null,
    commit: null,
    tag: null,
    repo: artifact.repo,
    signedBy: null,
    published: false,
  };
}

function checkWindowsName(fileName: string, commit: string): boolean {
  const stamped = WIN_FILE_COMMIT_RE.exec(fileName);
  // A malformed -g stamp must not fall through as a prerelease suffix.
  if (stamped) return !/-g/i.test(stamped[1]) && commit.startsWith(stamped[2]);
  return !/-g/i.test(fileName) && WIN_FILE_PLAIN_RE.test(fileName);
}

function checkAndroidName(
  fileName: string,
  commit: string | null,
  sourceTag: string | null,
  distributionTag: string | null,
  tool: boolean,
): boolean {
  if (!APK_FILE_RE.test(fileName)) return false;
  const stamped = APK_COMMIT_FILE_RE.exec(fileName);
  if (!stamped) return distributionTag !== null && fileName === `wrfcoin-${distributionTag}.apk`;
  const [, version, buildNum, prefix] = stamped;
  if (!posInt(Number(buildNum)) || !commit?.startsWith(prefix)) return false;
  // Independent bundle tags need not be versions. A version claim must agree.
  return [sourceTag, distributionTag].every(tag =>
    !tag || (tool && !/^v?\d+\.\d+\.\d+$/i.test(tag)) || tag === version || tag === `v${version}`,
  );
}

/** One standalone entry. A tool-generated file requires its enclosing release. */
export function parseArtifact(raw: unknown): DownloadArtifact | null {
  return parseEntry(raw, null);
}

function parseEntry(raw: unknown, release: string | null): DownloadArtifact | null {
  if (!isRecord(raw)) return null;
  const id = str(raw.id);
  const kind = raw.kind === 'git' || raw.kind === 'file' ? raw.kind : null;
  if (!id || !kind) return null;

  const parsedUrl = parseCanonicalUrl(raw.url, kind);
  const url = parsedUrl?.url ?? null;
  // public_release.py uses repository for source identity, even when the
  // distribution is hosted by infra. Legacy repo-only rows bind tag to URL.
  const tool = raw.repository !== undefined;
  const repo = exactStr(tool ? raw.repository : raw.repo);
  const repoValid = (repo !== null && REPO_RE.test(repo)) || (!tool && raw.repo == null);
  const aliasesAgree = !tool || raw.repo === undefined || raw.repo === repo;
  const tagPresent = raw.tag !== undefined && raw.tag !== null;
  const tag = tagPresent ? exactStr(raw.tag) : null;
  const tagInvalid = tagPresent && (!tag || !TAG_RE.test(tag));
  const strictProfile = id === WINDOWS_NODE_ID || id === ANDROID_APK_ID;

  let sha256: string | null;
  if (strictProfile) {
    const exactSha = exactStr(raw.sha256);
    sha256 = exactSha && SHA256_RE.test(exactSha) && nonPlaceholderHex(exactSha) ? exactSha : null;
  } else {
    const sha256Raw = exactStr(raw.sha256)?.toLowerCase() ?? null;
    sha256 = sha256Raw && SHA256_RE.test(sha256Raw) && nonPlaceholderHex(sha256Raw) ? sha256Raw : null;
  }

  const commitRaw = exactStr(raw.commit);
  const commit = strictProfile
    ? (commitRaw && COMMIT_RE.test(commitRaw) && nonPlaceholderHex(commitRaw) ? commitRaw : null)
    : (commitRaw && COMMIT_RE.test(commitRaw.toLowerCase()) && nonPlaceholderHex(commitRaw.toLowerCase())
      ? commitRaw.toLowerCase()
      : null);

  const claimsPublished = raw.published === true;
  let verifiable = false;
  const sourceValid = !tool || (repo && tag && tag.length <= 128 && commit?.length === 40 && commitRaw === commit);
  if (claimsPublished && !tagInvalid && repoValid && aliasesAgree && sourceValid) {
    if (strictProfile && kind !== 'file') {
      verifiable = false;
    } else if (kind === 'file' && parsedUrl?.fileName && sha256) {
      const distributionValid = tool
        ? release !== null && release.length <= 128 && TAG_RE.test(release) && parsedUrl.tag === release &&
          (parsedUrl.repo === repo || parsedUrl.repo === 'wrfcoin/infra')
        : (!parsedUrl.repo || repo === null || repo === parsedUrl.repo) &&
          (!parsedUrl.tag || tag === null || tag === parsedUrl.tag);
      if (distributionValid) {
        if (id === WINDOWS_NODE_ID) {
          verifiable = repo === 'wrfcoin/core4' && !!tag && !!commit && !!posInt(raw.size) &&
            checkWindowsName(parsedUrl.fileName, commit);
        } else if (id === ANDROID_APK_ID) {
          verifiable = (!repo || repo === 'wrfcoin/mobile') &&
            (tool || !parsedUrl.repo || parsedUrl.repo === 'wrfcoin/mobile') && !!posInt(raw.size) &&
            checkAndroidName(parsedUrl.fileName, commit, tag, parsedUrl.tag, tool);
        } else {
          verifiable = true;
        }
      }
    } else if (kind === 'git' && commit) {
      if (!tool && raw.url == null) {
        verifiable = true;
      } else if (parsedUrl) {
        verifiable = (!repo || repo === parsedUrl.repo) &&
          (id !== 'node-source' || parsedUrl.repo === 'wrfcoin/core4') &&
          (parsedUrl.treeCommit ? parsedUrl.treeCommit === commitRaw : !tool);
      }
    }
  }
  const published = claimsPublished && verifiable;

  return {
    id,
    kind,
    url: published ? url : kind === 'git' ? url : null,
    size: published ? (strictProfile ? posInt(raw.size) : int(raw.size)) : null,
    sha256: published ? sha256 : null,
    commit: published ? commit : null,
    tag: published ? tag : null,
    repo,
    signedBy: published ? str(raw.signedBy) : null,
    published,
  };
}

/** Whole manifest; tolerant of missing fields, strict about what counts as published. */
export function parseManifest(raw: unknown): DownloadsManifest {
  const record = isRecord(raw) ? raw : {};
  const list = Array.isArray(record.artifacts) ? record.artifacts : [];

  const grouped = new Map<string, Array<{ artifact: DownloadArtifact; claimsPublished: boolean }>>();
  for (const entry of list) {
    const artifact = parseEntry(entry, exactStr(record.release));
    if (!artifact) continue;
    const claimsPublished = isRecord(entry) && entry.published === true;
    const bucket = grouped.get(artifact.id) ?? [];
    bucket.push({ artifact, claimsPublished });
    grouped.set(artifact.id, bucket);
  }

  const artifacts: DownloadArtifact[] = [];
  for (const entries of grouped.values()) {
    if (entries.length === 1) {
      artifacts.push(entries[0].artifact);
    } else {
      // Ambiguous duplicate id: never silently pick first-wins when any copy claims published.
      artifacts.push(demoteArtifact(entries[0].artifact));
    }
  }

  // Demote published file entries with colliding canonical URL, file name, or SHA-256.
  const urlCounts = new Map<string, number>();
  const nameCounts = new Map<string, number>();
  const shaCounts = new Map<string, number>();
  for (const artifact of artifacts) {
    if (artifact.kind !== 'file' || !artifact.published) continue;
    if (artifact.url) urlCounts.set(artifact.url, (urlCounts.get(artifact.url) ?? 0) + 1);
    const name = fileNameOf(artifact.url);
    if (name) nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
    if (artifact.sha256) shaCounts.set(artifact.sha256, (shaCounts.get(artifact.sha256) ?? 0) + 1);
  }
  const resolved = artifacts.map(artifact => {
    if (artifact.kind !== 'file' || !artifact.published) return artifact;
    const name = fileNameOf(artifact.url);
    const collided =
      (artifact.url && (urlCounts.get(artifact.url) ?? 0) > 1) ||
      (name && (nameCounts.get(name) ?? 0) > 1) ||
      (artifact.sha256 && (shaCounts.get(artifact.sha256) ?? 0) > 1);
    return collided ? demoteArtifact(artifact) : artifact;
  });

  return { generated: str(record.generated), release: str(record.release), artifacts: resolved };
}

/** Truthful summary separating digest/format checks from cryptographic authenticity. */
export function describeManifestTrust(_manifest: DownloadsManifest): ManifestTrustStatus {
  return {
    integrity: 'checksum-format-only',
    authenticity: 'unverified',
    detachedSignature: false,
    trustAnchorConfigured: false,
    note:
      'Checksum format, asset identity, URL canonicalization, and duplicate checks only. ' +
      'The manifest has no detached signature and no configured trust anchor; downloads are not authenticated here.',
  };
}

export async function loadDownloadsManifest(signal?: globalThis.AbortSignal): Promise<ManifestOutcome> {
  try {
    const response = await fetch(DOWNLOADS_MANIFEST_PATH, {
      signal,
      cache: 'no-cache',
      headers: { accept: 'application/json' },
    });
    if (!response.ok) return { kind: 'error' };
    const body: unknown = await response.json();
    return { kind: 'ok', manifest: parseManifest(body) };
  } catch (error) {
    if (signal?.aborted) throw error;
    return { kind: 'error' };
  }
}

/** "48.2 MB" / "612 KB" / "900 B"; null when unknown. */
export function formatBytes(size: number | null): string | null {
  if (size === null) return null;
  if (size >= 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  if (size >= 1024) return `${Math.round(size / 1024)} KB`;
  return `${size} B`;
}

/** Last path segment of a download URL, for display next to the size. */
export function fileNameOf(url: string | null): string | null {
  if (!url) return null;
  try {
    const name = new URL(url, 'https://wrfcoin.com').pathname.split('/').filter(Boolean).pop();
    return name ? decodeURIComponent(name) : null;
  } catch {
    return null;
  }
}
