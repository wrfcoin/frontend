/**
 * The one rule for how the station page may describe a reading's freshness (Epic 21). Every label that says
 * "newest", "latest" or "last update" comes from here: the header, the derived values, the compare card and
 * the report summary.
 *
 *  - source 'scan': the reading came from this page's scan of recent blocks. 'compare': the reading the
 *    compare read used (cached apart from the scan, so at most "latest found"). 'none': the scan holds no
 *    usable reading. Station metadata (lastUpdatedAt) is never a source.
 *  - partial: the backend cut its scan of recent blocks short, so newer readings may exist.
 *  - future: the reading is stamped more than the skew allowance ahead of the clock (isFutureReading).
 */
export type Freshness = 'newest' | 'latest_found' | 'future' | 'none_in_scan';

export function readingFreshness({ partial, future, source }: { partial: boolean; future: boolean; source: 'scan' | 'compare' | 'none' }): Freshness {
  if (source === 'none') return 'none_in_scan';
  if (future) return 'future';
  // The compare read is cached apart from the readings poll and may already be superseded: never "newest".
  if (source === 'compare') return 'latest_found';
  return partial ? 'latest_found' : 'newest';
}

export const FRESHNESS_TEXT: Record<Freshness, {
  /** Page header, given the reading's relative time. */
  header: (when: string) => string;
  /** "Calculated from …" */
  reading: string;
  /** Compare card caption, before the reading's time. */
  caption: string;
}> = {
  newest: { header: (when) => `Last update: ${when}`, reading: 'the newest reading', caption: 'Reading compared' },
  latest_found: { header: (when) => `Latest reading found: ${when}`, reading: 'the latest reading found', caption: 'Reading compared' },
  future: {
    header: () => 'Latest reading has a time in the future',
    reading: 'a reading with a time in the future',
    caption: 'Reading compared, with a time in the future (check the station\'s clock)',
  },
  none_in_scan: { header: () => 'No reading found in this scan', reading: 'no reading', caption: 'No reading found in this scan' },
};
