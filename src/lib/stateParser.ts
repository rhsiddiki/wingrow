// US State Extraction Utility for WinGrow Work Orders

const VALID_STATE_CODES = new Set([
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA',
  'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD',
  'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ',
  'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC',
  'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY',
  'DC', 'PR', 'VI', 'GU'
]);

export function extractStateFromAddress(address?: string | null): string | null {
  if (!address || typeof address !== 'string') return null;
  const trimmed = address.trim();
  if (trimmed.toLowerCase().includes('pending verification')) return null;

  // 1. State code preceding ZIP code (e.g., 'Spring Hill, TN 37176' or 'Del Valle TX, 78617')
  const zipMatch = trimmed.match(/(?:,\s*|\s+)([A-Za-z]{2}),?\s+\d{5}(?:-\d{4})?\s*$/);
  if (zipMatch) {
    const code = zipMatch[1].toUpperCase();
    if (VALID_STATE_CODES.has(code)) return code;
  }

  // 2. State code followed by comma or separator before zip inside string
  const midZipMatch = trimmed.match(/(?:,\s*|\s+)([A-Za-z]{2}),?\s+\d{5}(?:-\d{4})?/);
  if (midZipMatch) {
    const code = midZipMatch[1].toUpperCase();
    if (VALID_STATE_CODES.has(code)) return code;
  }

  // 3. State code at the end of the string (e.g., 'Montgomery, WV')
  const endMatch = trimmed.match(/(?:,\s*|\s+)([A-Za-z]{2})\s*$/);
  if (endMatch) {
    const code = endMatch[1].toUpperCase();
    if (VALID_STATE_CODES.has(code)) return code;
  }

  // 4. Comma-separated state abbreviation within address (e.g., 'Cleveland, OH, 44109')
  const commaMatch = trimmed.match(/,\s*([A-Za-z]{2})(?:\s+|,|$)/);
  if (commaMatch) {
    const code = commaMatch[1].toUpperCase();
    if (VALID_STATE_CODES.has(code)) return code;
  }

  return null;
}
