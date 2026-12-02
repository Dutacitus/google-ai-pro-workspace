import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(THIS_DIR, '../../../..');

const SIDEPANEL_HTML = path.join(ROOT_DIR, 'packages/extension/entrypoints/sidepanel/index.html');
const SIDEPANEL_CSS = path.join(ROOT_DIR, 'packages/extension/entrypoints/sidepanel/style.css');
const ERROR_BOUNDARY_TSX = path.join(
  ROOT_DIR,
  'packages/extension/entrypoints/sidepanel/components/ErrorBoundary.tsx'
);
const LAUNCHER_HTML = path.join(ROOT_DIR, 'packages/desktop-launcher/index.html');
const LAUNCHER_CSS = path.join(ROOT_DIR, 'packages/desktop-launcher/src/style.css');

interface Rgb {
  r: number;
  g: number;
  b: number;
  a: number;
}

function parseColor(raw: string, backdrop?: Rgb): Rgb {
  const value = raw.trim().toLowerCase();
  if (value.startsWith('#')) {
    const hex = value.slice(1);
    const full =
      hex.length === 3
        ? hex
            .split('')
            .map((ch) => ch + ch)
            .join('')
        : hex;
    return {
      r: parseInt(full.slice(0, 2), 16),
      g: parseInt(full.slice(2, 4), 16),
      b: parseInt(full.slice(4, 6), 16),
      a: 1
    };
  }
  const rgbaMatch = value.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/
  );
  if (!rgbaMatch) {
    throw new Error(`Unsupported color token: ${raw}`);
  }
  const r = Number(rgbaMatch[1]);
  const g = Number(rgbaMatch[2]);
  const b = Number(rgbaMatch[3]);
  const a = rgbaMatch[4] === undefined ? 1 : Number(rgbaMatch[4]);
  if (a >= 1 || !backdrop) {
    return { r, g, b, a };
  }
  return {
    r: r * a + backdrop.r * (1 - a),
    g: g * a + backdrop.g * (1 - a),
    b: b * a + backdrop.b * (1 - a),
    a: 1
  };
}

function relativeLuminance(rgb: Rgb): number {
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

function contrastRatio(fgRaw: string, bgRaw: string, backdropRaw?: string): number {
  const backdrop = backdropRaw ? parseColor(backdropRaw) : undefined;
  const bg = parseColor(bgRaw, backdrop);
  const fg = parseColor(fgRaw, bg);
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function parseCssVars(body: string): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const match of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    vars[match[1]] = match[2].trim();
  }
  return vars;
}

function extractThemeBlocks(css: string): {
  dark: Record<string, string>;
  lightExplicit: Record<string, string>;
  lightMedia: Record<string, string>;
  componentCss: string;
} {
  const darkMatch = css.match(/^:root\s*\{([\s\S]*?)\n\}/m);
  const lightExplicitMatch = css.match(/:root\[data-theme='light'\]\s*\{([\s\S]*?)\n\}/);
  const lightMediaMatch = css.match(
    /@media\s*\(prefers-color-scheme:\s*light\)\s*\{\s*:root:not\(\[data-theme='dark'\]\)\s*\{([\s\S]*?)\n\s*\}\s*\n\}/
  );
  if (!darkMatch || !lightExplicitMatch || !lightMediaMatch) {
    throw new Error('Missing expected theme token blocks in CSS');
  }
  const mediaEnd = (lightMediaMatch.index ?? 0) + lightMediaMatch[0].length;
  return {
    dark: parseCssVars(darkMatch[1]),
    lightExplicit: parseCssVars(lightExplicitMatch[1]),
    lightMedia: parseCssVars(lightMediaMatch[1]),
    componentCss: css.slice(mediaEnd)
  };
}

function assertThemeContrast(
  label: string,
  vars: Record<string, string>,
  extraPairs: Array<[string, string, number]> = []
): void {
  const basePairs: Array<[string, string, number]> = [
    ['--text', '--bg', 7.0],
    ['--text', '--surface', 7.0],
    ['--text', '--surface-2', 4.5],
    ['--text-muted', '--bg', 4.5],
    ['--text-muted', '--surface', 4.5],
    ['--text-muted', '--surface-2', 4.5],
    ['--text-dim', '--bg', 4.5],
    ['--text-dim', '--surface', 4.5],
    ['--text-dim', '--surface-2', 4.5],
    ['--disabled-text', '--disabled-bg', 4.5],
    ['--accent', '--bg', 4.5],
    ['--accent', '--surface', 4.5],
    ['--accent', '--accent-bg', 4.5],
    ['--accent-ink', '--accent', 4.5],
    ['--green', '--bg', 4.5],
    ['--green', '--surface', 4.5],
    ['--green', '--green-bg', 4.5],
    ['--green-ink', '--green', 4.5],
    ['--amber', '--bg', 4.5],
    ['--amber', '--surface', 4.5],
    ['--amber', '--amber-bg', 4.5],
    ['--amber-ink', '--amber', 4.5],
    ['--red', '--bg', 4.5],
    ['--red', '--surface', 4.5],
    ['--red', '--red-bg', 4.5],
    ['--danger-ink', '--red', 4.5],
    ...extraPairs
  ];

  for (const [fgKey, bgKey, minRatio] of basePairs) {
    const fg = vars[fgKey];
    const bg = vars[bgKey];
    expect(fg, `${label} missing ${fgKey}`).toBeTruthy();
    expect(bg, `${label} missing ${bgKey}`).toBeTruthy();
    const ratio = contrastRatio(fg, bg, vars['--surface']);
    expect(ratio, `${label} ${fgKey} (${fg}) on ${bgKey} (${bg})`).toBeGreaterThanOrEqual(minRatio);
  }
}

describe('theme styling & WCAG 2.1 contrast regression', () => {
  it('never hardcodes inline background or color on <html> or <body> in index.html', () => {
    const htmlFiles = [SIDEPANEL_HTML, LAUNCHER_HTML];
    for (const file of htmlFiles) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toMatch(/<(?:html|body)\b[^>]*\bstyle\s*=[^>]*\b(?:background|color)\b/i);
    }
  });

  it('keeps light explicit and prefers-color-scheme light tokens identical and WCAG AA compliant', () => {
    const sidepanel = extractThemeBlocks(fs.readFileSync(SIDEPANEL_CSS, 'utf8'));
    const launcher = extractThemeBlocks(fs.readFileSync(LAUNCHER_CSS, 'utf8'));

    expect(sidepanel.lightExplicit).toEqual(sidepanel.lightMedia);
    expect(launcher.lightExplicit).toEqual(launcher.lightMedia);

    const sidepanelExtra: Array<[string, string, number]> = [
      ['--tip-text', '--accent-bg', 4.5],
      ['--warn-text', '--amber-bg', 4.5],
      ['--badge-video-text', '--accent-bg', 4.5],
      ['--badge-music-text', '--green-bg', 4.5],
      ['--badge-image-text', '--purple-bg', 4.5],
      ['--badge-text-text', '--amber-bg', 4.5]
    ];

    assertThemeContrast('sidepanel dark', sidepanel.dark, sidepanelExtra);
    assertThemeContrast('sidepanel light', sidepanel.lightExplicit, sidepanelExtra);
    assertThemeContrast('launcher dark', launcher.dark);
    assertThemeContrast('launcher light', launcher.lightExplicit);
  });

  it('avoids hardcoded dark-only rgba tints in component CSS rules and bare dark hex in ErrorBoundary', () => {
    for (const cssFile of [SIDEPANEL_CSS, LAUNCHER_CSS]) {
      const { componentCss } = extractThemeBlocks(fs.readFileSync(cssFile, 'utf8'));
      expect(componentCss).not.toMatch(/rgba\(\s*(?:138,\s*180,\s*248|168,\s*199,\s*250|251,\s*188,\s*4)\b/);
    }

    const errorBoundary = fs.readFileSync(ERROR_BOUNDARY_TSX, 'utf8');
    expect(errorBoundary).toContain("var(--bg, #131314)");
    expect(errorBoundary).toContain("var(--surface, #1e1f20)");
    expect(errorBoundary).not.toMatch(/background:\s*'#131314'/);
  });
});
