// Presentation only. A slower-than-usual arrival does not invalidate a block.
const LONG_INTERVAL_SECONDS = 2 * 77;

export function hashKey(hash) {
  if (typeof hash !== 'string' || !/^(?:0x)?[a-f0-9]{64}$/i.test(hash)) return null;
  const key = hash.replace(/^0x/i, '').toLowerCase();
  return /^0+$/.test(key) ? null : key;
}

function readTime(value) {
  const time =
    typeof value === 'number'
      ? value < 1e12
        ? value * 1000
        : value
      : typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/i.test(value)
        ? Date.parse(value)
        : NaN;
  const date = new Date(time);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

export function connection(before, after) {
  if (!before || !after) return 'unknown';
  if (before.height + 1 !== after.height) return 'gap';
  const expected = hashKey(before.hash);
  const parent = hashKey(after.previousHash);
  if (!expected || !parent) return 'unknown';
  return parent === expected ? 'linked' : 'mismatch';
}

export function normalizeBlocks(input) {
  const heights = new Map();
  const hashes = new Map();
  for (const block of input) {
    const key = hashKey(block?.hash);
    if (!key || !Number.isSafeInteger(block.height) || block.height < 0) continue;
    const prior = heights.get(block.height);
    if (prior === null || (prior && prior.key !== key)) {
      // Two choices at one height need a canonical answer from the caller.
      heights.set(block.height, null);
    } else {
      heights.set(block.height, {
        source: block,
        key,
        height: block.height,
        hash: block.hash,
        previousHash: hashKey(block.previousHash) ? block.previousHash : null,
        timestamp: readTime(block.timestamp),
        transactions:
          Number.isSafeInteger(block.transactions) && block.transactions >= 0 ? block.transactions : null,
        producer: typeof block.producer === 'string' ? block.producer.trim() || null : null,
      });
    }
    if (!hashes.has(key)) hashes.set(key, block.height);
    else if (hashes.get(key) !== block.height) hashes.set(key, null);
  }
  const ordered = [...heights.values()]
    .filter((row) => row && hashes.get(row.key) === row.height)
    .sort((a, b) => a.height - b.height);
  return ordered.map((block, i) => {
    const before = ordered[i - 1];
    const link = connection(before, block);
    const seconds =
      link === 'linked' && before.timestamp && block.timestamp
        ? Math.floor((Date.parse(block.timestamp) - Date.parse(before.timestamp)) / 1000)
        : null;
    return { ...block, link, lateSeconds: seconds > LONG_INTERVAL_SECONDS ? seconds : null };
  });
}

export function arrivalCount(previous, current) {
  const tip = previous.at(-1);
  if (!tip) return 0;
  const anchor = current.findIndex((b) => b.key === tip.key && b.height === tip.height);
  if (anchor === -1) return 0;
  const added = current.slice(anchor + 1);
  return added.every((b) => b.link === 'linked') ? added.length : 0;
}
