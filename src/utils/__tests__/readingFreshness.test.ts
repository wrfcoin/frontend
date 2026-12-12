import { describe, expect, it } from '@jest/globals';
import { FRESHNESS_TEXT, readingFreshness } from '../readingFreshness';

describe('readingFreshness: the one rule for freshness words', () => {
  it.each([
    // partial, future, source  -> freshness
    [false, false, 'scan', 'newest'],
    [true, false, 'scan', 'latest_found'],
    [false, true, 'scan', 'future'],
    [true, true, 'scan', 'future'],
    [false, false, 'none', 'none_in_scan'],
    [true, false, 'none', 'none_in_scan'],
    [false, true, 'none', 'none_in_scan'],
    [true, true, 'none', 'none_in_scan'],
    // The compare read is cached apart from the readings poll: at most "latest found", never "newest".
    [false, false, 'compare', 'latest_found'],
    [true, false, 'compare', 'latest_found'],
    [false, true, 'compare', 'future'],
    [true, true, 'compare', 'future'],
  ] as const)('partial=%s future=%s source=%s -> %s', (partial, future, source, expected) => {
    expect(readingFreshness({ partial, future, source })).toBe(expected);
  });

  it('only "newest" may say newest or give a last update; nothing else claims to be current', () => {
    expect(FRESHNESS_TEXT.newest.header('5 min ago')).toBe('Last update: 5 min ago');
    expect(FRESHNESS_TEXT.latest_found.header('5 min ago')).toBe('Latest reading found: 5 min ago');
    expect(FRESHNESS_TEXT.none_in_scan.header('2 days ago')).toBe('No reading found in this scan');
    expect(FRESHNESS_TEXT.future.header('in 1 h')).toBe('Latest reading has a time in the future');
    expect(FRESHNESS_TEXT.latest_found.caption).toBe('Reading compared');
    expect(FRESHNESS_TEXT.newest.caption).toBe('Reading compared');
    for (const kind of ['latest_found', 'future', 'none_in_scan'] as const) {
      const t = FRESHNESS_TEXT[kind];
      expect(`${t.header('x')} ${t.reading} ${t.caption}`).not.toMatch(/[Nn]ewest|Last update/);
    }
  });
});
