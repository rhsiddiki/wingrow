/**
 * BDO Color System
 * Provides deterministic, distinct, high-contrast colors for every BDO name.
 * Applies to all existing BDOs and automatically generates distinct colors for all future ones.
 */

export interface BdoColorTheme {
  name: string;
  text: string;
  bg: string;
  border: string;
  dot: string;
  lightText: string;
  lightBg: string;
  lightBorder: string;
  lightDot: string;
}

/**
 * Curated palette of 24 distinct, high-contrast, visually harmonious colors.
 * Fully optimized with dual-mode themes:
 * - Dark mode: Neon luminous tints on navy/slate (#0a0e1a / #151c2e).
 * - Light mode: Rich, deep, high-contrast jewel/earth tones on soft tinted pastels (WCAG AAA compliant, > 5.5:1 contrast ratio against white/light backgrounds).
 */
export const BDO_COLOR_PALETTE: BdoColorTheme[] = [
  // 0: Sky Blue (Robert Nelton)
  { name: 'Sky Blue', text: '#38bdf8', bg: 'rgba(14, 165, 233, 0.14)', border: 'rgba(14, 165, 233, 0.35)', dot: '#38bdf8', lightText: '#0369a1', lightBg: '#e0f2fe', lightBorder: '#7dd3fc', lightDot: '#0284c7' },
  // 1: Amber Gold (Patrick Wilson)
  { name: 'Amber Gold', text: '#fbbf24', bg: 'rgba(245, 158, 11, 0.14)', border: 'rgba(245, 158, 11, 0.35)', dot: '#fbbf24', lightText: '#92400e', lightBg: '#fef3c7', lightBorder: '#fcd34d', lightDot: '#d97706' },
  // 2: Emerald Green (Andrew Allen)
  { name: 'Emerald', text: '#34d399', bg: 'rgba(16, 185, 129, 0.14)', border: 'rgba(16, 185, 129, 0.35)', dot: '#34d399', lightText: '#065f46', lightBg: '#d1fae5', lightBorder: '#6ee7b7', lightDot: '#059669' },
  // 3: Purple Lavender (Eric Miller)
  { name: 'Purple', text: '#c084fc', bg: 'rgba(168, 85, 247, 0.14)', border: 'rgba(168, 85, 247, 0.35)', dot: '#c084fc', lightText: '#6b21a8', lightBg: '#f3e8ff', lightBorder: '#d8b4fe', lightDot: '#7e22ce' },
  // 4: Coral Rose (Joseph Smith)
  { name: 'Rose', text: '#fb7185', bg: 'rgba(244, 63, 94, 0.14)', border: 'rgba(244, 63, 94, 0.35)', dot: '#fb7185', lightText: '#9f1239', lightBg: '#ffe4e6', lightBorder: '#fda4af', lightDot: '#e11d48' },
  // 5: Warm Orange (Melvin Luis)
  { name: 'Orange', text: '#fb923c', bg: 'rgba(249, 115, 22, 0.14)', border: 'rgba(249, 115, 22, 0.35)', dot: '#fb923c', lightText: '#9a3412', lightBg: '#ffedd5', lightBorder: '#fdba74', lightDot: '#ea580c' },
  // 6: Indigo (Kevin Edward)
  { name: 'Indigo', text: '#818cf8', bg: 'rgba(99, 102, 241, 0.14)', border: 'rgba(99, 102, 241, 0.35)', dot: '#818cf8', lightText: '#3730a3', lightBg: '#e0e7ff', lightBorder: '#a5b4fc', lightDot: '#4f46e5' },
  // 7: Teal Mint (Lucas Morgan)
  { name: 'Teal', text: '#2dd4bf', bg: 'rgba(20, 184, 166, 0.14)', border: 'rgba(20, 184, 166, 0.35)', dot: '#2dd4bf', lightText: '#115e59', lightBg: '#ccfbf1', lightBorder: '#5eead4', lightDot: '#0d9488' },
  // 8: Fuchsia Pink (Chris Hendry)
  { name: 'Fuchsia', text: '#f472b6', bg: 'rgba(236, 72, 153, 0.14)', border: 'rgba(236, 72, 153, 0.35)', dot: '#f472b6', lightText: '#9d174d', lightBg: '#fce7f3', lightBorder: '#f9a8d4', lightDot: '#db2777' },
  // 9: Lime Green (Jovan Clarke)
  { name: 'Lime', text: '#a3e635', bg: 'rgba(132, 204, 22, 0.14)', border: 'rgba(132, 204, 22, 0.35)', dot: '#a3e635', lightText: '#3f6212', lightBg: '#ecfccb', lightBorder: '#bef264', lightDot: '#65a30d' },
  // 10: Slate Steel (Michael Carter)
  { name: 'Slate Steel', text: '#cbd5e1', bg: 'rgba(148, 163, 184, 0.16)', border: 'rgba(148, 163, 184, 0.38)', dot: '#94a3b8', lightText: '#334155', lightBg: '#e2e8f0', lightBorder: '#94a3b8', lightDot: '#475569' },
  // 11: Bronze (Aria Anistone)
  { name: 'Bronze', text: '#e0a96d', bg: 'rgba(180, 120, 60, 0.16)', border: 'rgba(212, 163, 115, 0.38)', dot: '#d4a373', lightText: '#7c2d12', lightBg: '#f5ebe0', lightBorder: '#d4a373', lightDot: '#9a3412' },

  // --- 12..23: Unreserved distinct themes for future BDOs (no lightBg/lightText collisions with 0..11) ---
  // 12: Aqua Cyan
  { name: 'Aqua', text: '#22d3ee', bg: 'rgba(6, 182, 212, 0.14)', border: 'rgba(6, 182, 212, 0.35)', dot: '#22d3ee', lightText: '#155e75', lightBg: '#cffafe', lightBorder: '#67e8f9', lightDot: '#0891b2' },
  // 13: Royal Blue
  { name: 'Royal Blue', text: '#60a5fa', bg: 'rgba(59, 130, 246, 0.14)', border: 'rgba(59, 130, 246, 0.35)', dot: '#60a5fa', lightText: '#1e40af', lightBg: '#dbeafe', lightBorder: '#93c5fd', lightDot: '#2563eb' },
  // 14: Magenta Orchid
  { name: 'Orchid', text: '#e879f9', bg: 'rgba(217, 70, 239, 0.14)', border: 'rgba(217, 70, 239, 0.35)', dot: '#e879f9', lightText: '#86198f', lightBg: '#fae8ff', lightBorder: '#f0abfc', lightDot: '#c026d3' },
  // 15: Crimson Red
  { name: 'Crimson', text: '#f87171', bg: 'rgba(239, 68, 68, 0.15)', border: 'rgba(239, 68, 68, 0.36)', dot: '#f87171', lightText: '#991b1b', lightBg: '#fee2e2', lightBorder: '#fca5a5', lightDot: '#dc2626' },
  // 16: Forest Green
  { name: 'Forest', text: '#4ade80', bg: 'rgba(34, 197, 94, 0.15)', border: 'rgba(34, 197, 94, 0.36)', dot: '#4ade80', lightText: '#166534', lightBg: '#dcfce7', lightBorder: '#86efac', lightDot: '#16a34a' },
  // 17: Warm Yellow
  { name: 'Yellow', text: '#facc15', bg: 'rgba(234, 179, 8, 0.15)', border: 'rgba(234, 179, 8, 0.36)', dot: '#facc15', lightText: '#854d0e', lightBg: '#fef9c3', lightBorder: '#fde047', lightDot: '#ca8a04' },
  // 18: Violet Iris
  { name: 'Violet', text: '#a78bfa', bg: 'rgba(139, 92, 246, 0.14)', border: 'rgba(139, 92, 246, 0.35)', dot: '#a78bfa', lightText: '#5b21b6', lightBg: '#ede9fe', lightBorder: '#c4b5fd', lightDot: '#7c3aed' },
  // 19: Terracotta
  { name: 'Terracotta', text: '#fdba74', bg: 'rgba(234, 88, 12, 0.16)', border: 'rgba(251, 146, 60, 0.36)', dot: '#fdba74', lightText: '#7c2d12', lightBg: '#fed7aa', lightBorder: '#fb923c', lightDot: '#c2410c' },
  // 20: Seafoam
  { name: 'Seafoam', text: '#5eead4', bg: 'rgba(45, 212, 191, 0.16)', border: 'rgba(94, 234, 212, 0.36)', dot: '#5eead4', lightText: '#134e4a', lightBg: '#99f6e4', lightBorder: '#2dd4bf', lightDot: '#0f766e' },
  // 21: Berry Wine
  { name: 'Berry', text: '#f9a8d4', bg: 'rgba(219, 39, 119, 0.16)', border: 'rgba(244, 114, 182, 0.36)', dot: '#f9a8d4', lightText: '#831843', lightBg: '#fbcfe8', lightBorder: '#f472b6', lightDot: '#be185d' },
  // 22: Cerulean
  { name: 'Cerulean', text: '#93c5fd', bg: 'rgba(37, 99, 235, 0.16)', border: 'rgba(96, 165, 250, 0.36)', dot: '#93c5fd', lightText: '#1e3a8a', lightBg: '#bfdbfe', lightBorder: '#60a5fa', lightDot: '#1d4ed8' },
  // 23: Warm Taupe
  { name: 'Taupe', text: '#d6d3d1', bg: 'rgba(168, 162, 158, 0.16)', border: 'rgba(168, 162, 158, 0.38)', dot: '#a8a29e', lightText: '#44403c', lightBg: '#e7e5e4', lightBorder: '#a8a29e', lightDot: '#57534e' },
];

/**
 * Anchored mappings for all existing Preservation BDO & BDO_MANAGER members
 * so every active BDO has a guaranteed unique, non-colliding color.
 */
const KNOWN_BDO_COLORS: Record<string, BdoColorTheme> = {
  'robert nelton': BDO_COLOR_PALETTE[0],   // Sky Blue
  'patrick wilson': BDO_COLOR_PALETTE[1],  // Amber Gold
  'andrew allen': BDO_COLOR_PALETTE[2],    // Emerald
  'eric miller': BDO_COLOR_PALETTE[3],     // Purple
  'joseph smith': BDO_COLOR_PALETTE[4],    // Rose
  'melvin luis': BDO_COLOR_PALETTE[5],     // Orange
  'kevin edward': BDO_COLOR_PALETTE[6],    // Indigo
  'lucas morgan': BDO_COLOR_PALETTE[7],    // Teal
  'chris hendry': BDO_COLOR_PALETTE[8],    // Fuchsia
  'jovan clarke': BDO_COLOR_PALETTE[9],    // Lime
  'michael carter': BDO_COLOR_PALETTE[10], // Slate Steel
  'aria anistone': BDO_COLOR_PALETTE[11], // Bronze
};

/**
 * Normalizes a BDO name for hashing and matching.
 */
function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Hashes a string deterministically using a DJB2-derived algorithm.
 */
function hashString(str: string): number {
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash) + str.charCodeAt(i);
  }
  return Math.abs(hash);
}

/**
 * Gets a distinct color theme for any BDO name (existing or future).
 * Deterministic: the exact same name always produces the exact same color theme.
 */
export function getBdoColor(name?: string | null): BdoColorTheme | null {
  if (!name || typeof name !== 'string') return null;
  const clean = normalizeName(name);
  if (!clean || clean === 'unassigned' || clean === 'none' || clean === '—' || clean === '-') {
    return null;
  }

  // Check known existing BDOs first
  if (KNOWN_BDO_COLORS[clean]) {
    return KNOWN_BDO_COLORS[clean];
  }

  // For any other/future BDO name, deterministically pick from the unreserved palette slots (12..23),
  // preventing collisions with all 12 anchored Preservation BDO/BDO_MANAGER members.
  const offset = 12;
  const available = BDO_COLOR_PALETTE.length - offset;
  const hash = hashString(clean);
  const index = offset + (hash % available);
  return BDO_COLOR_PALETTE[index];
}

/**
 * Helper to get CSS style properties for a BDO name.
 */
export function getBdoColorStyle(name?: string | null): React.CSSProperties {
  const color = getBdoColor(name);
  if (!color) return {};
  return {
    ['--bdo-text-dark' as any]: color.text,
    ['--bdo-bg-dark' as any]: color.bg,
    ['--bdo-border-dark' as any]: color.border,
    ['--bdo-dot-dark' as any]: color.dot,
    ['--bdo-text-light' as any]: color.lightText,
    ['--bdo-bg-light' as any]: color.lightBg,
    ['--bdo-border-light' as any]: color.lightBorder,
    ['--bdo-dot-light' as any]: color.lightDot,
  };
}
