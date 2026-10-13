export const DEFAULT_BRAND_COLOR = "#1b4d36";

const HEX_RE = /^#[0-9a-f]{6}$/;

export function normalizeBrandColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const hex = value.trim().toLowerCase();
  return HEX_RE.test(hex) ? hex : null;
}

type RGB = [number, number, number];

function hexToRgb(hex: string): RGB {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
}

function rgbToHex([r, g, b]: RGB): string {
  return `#${[r, g, b].map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, "0")).join("")}`;
}

function luminance([r, g, b]: RGB): number {
  const [lr, lg, lb] = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

export function contrastRatio(a: string, b: string): number {
  const la = luminance(hexToRgb(a));
  const lb = luminance(hexToRgb(b));
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

const WHITE: RGB = [255, 255, 255];
const BLACK: RGB = [0, 0, 0];
const SAND = "#f6f5f2";
const ON_TURF = "#f5f7f4";

export type BrandTheme = {
  turf: string;
  turfDeep: string;
  lime: string;
  limeSoft: string;
};

/** Mesmas cores do :root em globals.css. */
export const DEFAULT_THEME: BrandTheme = {
  turf: "#1b4d36",
  turfDeep: "#0f2e20",
  lime: "#d4e8a0",
  limeSoft: "#eef5d8",
};

/**
 * Deriva as cores da página a partir da cor da arena, escurecendo/clareando
 * até que texto e fundo tenham contraste legível (mínimo 4.5:1).
 */
export function brandTheme(color: string): BrandTheme {
  const base = hexToRgb(normalizeBrandColor(color) ?? DEFAULT_BRAND_COLOR);

  let turf = rgbToHex(base);
  for (let t = 0.08; contrastRatio(turf, ON_TURF) < 4.8 || contrastRatio(turf, SAND) < 4.5; t += 0.08) {
    turf = rgbToHex(mix(base, BLACK, Math.min(t, 1)));
  }
  const turfRgb = hexToRgb(turf);
  const turfDeep = rgbToHex(mix(turfRgb, BLACK, 0.45));

  let lime = rgbToHex(mix(base, WHITE, 0.62));
  for (let t = 0.7; contrastRatio(lime, turfDeep) < 6; t += 0.06) {
    lime = rgbToHex(mix(base, WHITE, Math.min(t, 1)));
  }
  const limeSoft = rgbToHex(mix(base, WHITE, 0.88));

  return { turf, turfDeep, lime, limeSoft };
}

export function brandThemeCss(color: string): string {
  const t = brandTheme(color);
  return `:root{--turf:${t.turf};--turf-deep:${t.turfDeep};--lime:${t.lime};--lime-soft:${t.limeSoft};}`;
}

/**
 * Cor de destaque de uma imagem (pixels RGBA): ignora transparente e quase branco,
 * e prefere cores saturadas. Sem cor marcante, usa o tom escuro mais comum.
 */
export function pickBrandColor(pixels: Uint8Array | Buffer, channels: number): string | null {
  const buckets = new Map<number, { n: number; r: number; g: number; b: number; sat: number }>();
  for (let i = 0; i + channels - 1 < pixels.length; i += channels) {
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    const a = channels === 4 ? pixels[i + 3] : 255;
    if (a < 128) continue;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    if (min > 225) continue;
    const sat = max === 0 ? 0 : (max - min) / max;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bucket = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0, sat: 0 };
    bucket.n += 1;
    bucket.r += r;
    bucket.g += g;
    bucket.b += b;
    bucket.sat += sat;
    buckets.set(key, bucket);
  }
  if (buckets.size === 0) return null;

  let best: { score: number; rgb: RGB } | null = null;
  let bestGray: { n: number; rgb: RGB } | null = null;
  for (const bucket of buckets.values()) {
    const rgb: RGB = [bucket.r / bucket.n, bucket.g / bucket.n, bucket.b / bucket.n];
    const sat = bucket.sat / bucket.n;
    if (sat >= 0.25) {
      const score = bucket.n * (0.5 + sat);
      if (!best || score > best.score) best = { score, rgb };
    } else if (!bestGray || bucket.n > bestGray.n) {
      bestGray = { n: bucket.n, rgb };
    }
  }
  const chosen = best?.rgb ?? bestGray?.rgb;
  return chosen ? rgbToHex(chosen) : null;
}
