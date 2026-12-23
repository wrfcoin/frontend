/**
 * The label of the focused field is 12px text. MUI colours it with primary.main, which measured 4.3:1 in a dark dialog.
 * Jest stubs createTheme, so here it hands back its options: what is checked is the rule the dark theme is built from.
 */
import { describe, it, expect, jest } from '@jest/globals';
import { compositeOver, contrastRatio, hexToRgb, parseRgba, type Rgb } from '../contrast';
import { bgPrimary, bgSecondary, error, glass, primary } from '../tokens';

jest.unstable_mockModule('@mui/material/styles', () => ({ createTheme: (options: unknown) => options }));
const { darkTheme } = await import('../index');

type Variant = { props: { color?: string; error?: boolean }; style: Record<string, { color: string }> };
const root = darkTheme.components?.MuiFormLabel?.styleOverrides?.root as { variants: Variant[] } | undefined;
const focused = root?.variants.find(v => v.props.color === 'primary')?.style['&.Mui-focused'].color ?? primary;

const { rgb, alpha } = parseRgba(glass.background);
const SURFACES: [string, Rgb][] = [
  ['page', hexToRgb(bgPrimary)],
  ['card', hexToRgb(bgSecondary)],
  ['dialog (glass over the page)', compositeOver(rgb, alpha, hexToRgb(bgPrimary))],
  ['dialog as measured in a screenshot', hexToRgb('#1A2330')],
];

describe('dark theme: label of the focused field', () => {
  it.each(SURFACES)('holds 4.5:1 on the %s', (_, surface) => {
    expect(contrastRatio(hexToRgb(focused), surface)).toBeGreaterThanOrEqual(4.5);
  });
  it('a field with an error keeps the error colour while focused', () => {
    // Same strength as the focus rule and after it, so it wins.
    expect(root?.variants.slice(-1)[0]).toEqual({ props: { error: true }, style: { '&.Mui-error': { color: error } } });
  });
});
