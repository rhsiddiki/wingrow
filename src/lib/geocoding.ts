/**
 * WinGrow Geocoding & Proximity Engine
 * Primary Tier 0: Google Maps Platform Geocoding API & Routes API (Essentials Tier)
 * Fallback Tiers 1–6 (automatic if key absent or quota reached):
 *   1. US Census Bureau Geocoder
 *   2. OpenStreetMap Nominatim (full query, US-scoped & state-validated)
 *   3. Photon by Komoot (US bbox & state-validated)
 *   4. OpenStreetMap Nominatim (City / State / ZIP fallback)
 *   5. Zippopotam + Nominatim Postal Code lookup
 *   6. Offline US Major City Centroids
 */

import fs from 'fs';
import path from 'path';
import https from 'https';
import {
  haversineDistanceMiles,
  estimateDriveTimeMinutes,
  formatDriveTime,
} from './geoUtils';

const envFallbackCache: Record<string, string> = {};

function readEnvWithLocalFallback(varName: string): string {
  const fromProcess = (process.env[varName] || '').trim();
  if (fromProcess) return fromProcess;
  if (envFallbackCache[varName]) return envFallbackCache[varName];

  try {
    const envPath = path.join(process.cwd(), '.env.local');
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, 'utf8');
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx <= 0) continue;
        const key = line.slice(0, eqIdx).trim();
        const val = line.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
        if (key && val) {
          envFallbackCache[key] = val;
        }
      }
      return envFallbackCache[varName] || '';
    }
  } catch {
    // Ignore file read fallback errors
  }

  return '';
}

export function getGoogleMapsServerKey(): string {
  return readEnvWithLocalFallback('GOOGLE_MAPS_API_KEY') || readEnvWithLocalFallback('NEXT_PUBLIC_GOOGLE_MAPS_API_KEY');
}

export function getGoogleMapsBrowserKey(): string {
  return readEnvWithLocalFallback('NEXT_PUBLIC_GOOGLE_MAPS_API_KEY');
}

/**
 * Decodes a standard Google Maps 1e5 Encoded Polyline string into [lat, lng] coordinates.
 */
export function decodeGooglePolyline(encoded: string): [number, number][] {
  if (!encoded) return [];
  const points: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    shift = 0;
    result = 0;
    do {
      if (index >= encoded.length) break;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLng = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lng += dLng;

    points.push([lat / 1e5, lng / 1e5]);
  }

  return points;
}

function parseGoogleDurationSeconds(duration: string | number | null | undefined): number {
  if (typeof duration === 'number') return Number.isFinite(duration) ? duration : 0;
  if (typeof duration === 'string') {
    const num = parseFloat(duration.replace(/s$/i, '').trim());
    return Number.isFinite(num) ? num : 0;
  }
  return 0;
}

export { haversineDistanceMiles, estimateDriveTimeMinutes, formatDriveTime };

export type GeocodePrecision = 'rooftop' | 'street' | 'city' | 'zip' | 'approx';

export interface GeocodeResult {
  lat: number;
  lng: number;
  displayName: string;
  precision: GeocodePrecision;
  provider: string;
}

const US_STATE_NAME_TO_CODE: Record<string, string> = {
  alabama: 'AL',
  alaska: 'AK',
  arizona: 'AZ',
  arkansas: 'AR',
  california: 'CA',
  colorado: 'CO',
  connecticut: 'CT',
  delaware: 'DE',
  'district of columbia': 'DC',
  florida: 'FL',
  georgia: 'GA',
  hawaii: 'HI',
  idaho: 'ID',
  illinois: 'IL',
  indiana: 'IN',
  iowa: 'IA',
  kansas: 'KS',
  kentucky: 'KY',
  louisiana: 'LA',
  maine: 'ME',
  maryland: 'MD',
  massachusetts: 'MA',
  michigan: 'MI',
  minnesota: 'MN',
  mississippi: 'MS',
  missouri: 'MO',
  montana: 'MT',
  nebraska: 'NE',
  nevada: 'NV',
  'new hampshire': 'NH',
  'new jersey': 'NJ',
  'new mexico': 'NM',
  'new york': 'NY',
  'north carolina': 'NC',
  'north dakota': 'ND',
  ohio: 'OH',
  oklahoma: 'OK',
  oregon: 'OR',
  pennsylvania: 'PA',
  'rhode island': 'RI',
  'south carolina': 'SC',
  'south dakota': 'SD',
  tennessee: 'TN',
  texas: 'TX',
  utah: 'UT',
  vermont: 'VT',
  virginia: 'VA',
  washington: 'WA',
  'west virginia': 'WV',
  wisconsin: 'WI',
  wyoming: 'WY',
};

const VALID_US_STATE_CODES = new Set<string>(Object.values(US_STATE_NAME_TO_CODE));

export const US_STATES: Record<string, string> = {
  ...US_STATE_NAME_TO_CODE,
  ...Object.fromEntries(Array.from(VALID_US_STATE_CODES).map((code) => [code.toLowerCase(), code])),
};

function normalizeStateCode(value: string | null | undefined): string | null {
  if (!value) return null;
  const cleaned = value.trim().toLowerCase().replace(/^us-/, '');
  if (!cleaned) return null;
  const direct = US_STATES[cleaned];
  if (direct) return direct;
  const upper = cleaned.toUpperCase();
  return VALID_US_STATE_CODES.has(upper) ? upper : null;
}

export function extractUsState(query: string): string | null {
  const clean = (query || '').trim();
  if (!clean) return null;

  // Strip optional trailing country suffix before inspecting end tokens
  const stripped = clean.replace(/(?:,\s*|\s+)(?:USA|U\.S\.A\.|United States|US)\s*$/i, '').trim();

  // 1. State code before a 5-digit ZIP code anywhere near end (e.g. "AL 36613", ", TX 75201-1234")
  const codeBeforeZip = stripped.match(/(?:,\s*|\s)([A-Za-z]{2})\s+\d{5}(?:-\d{4})?\s*$/);
  if (codeBeforeZip) {
    const code = codeBeforeZip[1].toUpperCase();
    if (VALID_US_STATE_CODES.has(code)) return code;
  }

  // 2. Two-letter state code after comma at end of string (e.g. "Columbus, GA")
  const codeAfterComma = stripped.match(/,\s*([A-Za-z]{2})\s*$/);
  if (codeAfterComma) {
    const code = codeAfterComma[1].toUpperCase();
    if (VALID_US_STATE_CODES.has(code)) return code;
  }

  // 3. Space + 2-letter state code at end ONLY when not preceded by a street number alone (e.g. "Dallas TX")
  const codeAtEnd = stripped.match(/[A-Za-z]{2,}\s+([A-Za-z]{2})\s*$/);
  if (codeAtEnd) {
    const code = codeAtEnd[1].toUpperCase();
    // Avoid street directionals/suffixes like NE, NW, SE, SW, LN, RD, ST, DR, CT, PL
    if (
      VALID_US_STATE_CODES.has(code) &&
      !['NE', 'NW', 'SE', 'SW', 'ST', 'RD', 'LN', 'DR', 'CT', 'PL', 'WY', 'AL'].includes(code)
    ) {
      return code;
    }
  }

  // 4. Full state name (longer names first so "West Virginia" precedes "Virginia")
  const sortedStateNames = Object.keys(US_STATE_NAME_TO_CODE).sort((a, b) => b.length - a.length);
  const candidateSlice = stripped.includes(',') ? stripped.split(',').slice(1).join(',') : stripped;
  const searchTarget = candidateSlice.trim() || stripped;

  for (const name of sortedStateNames) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Do not match if immediately followed by a street suffix (e.g. "Washington St", "Georgia Ave")
    const re = new RegExp(
      `\\b${escaped}\\b(?!\\s+(?:st|street|ave|avenue|rd|road|dr|drive|ln|lane|blvd|boulevard|way|ct|court|pl|place|pkwy|parkway)\\b)`,
      'i'
    );
    if (re.test(searchTarget)) {
      return US_STATE_NAME_TO_CODE[name];
    }
  }

  return null;
}

export function extractUsZip(query: string): string | null {
  const clean = (query || '').trim();
  if (!clean) return null;

  const standalone = clean.match(/^\s*(\d{5})(?:-\d{4})?\s*$/);
  if (standalone) return standalone[1];

  const stripped = clean.replace(/(?:,\s*|\s+)(?:USA|U\.S\.A\.|United States|US)\s*$/i, '').trim();
  const trailingZip = stripped.match(/(?:,\s*|\s)(\d{5})(?:-\d{4})?\s*$/);
  if (trailingZip) return trailingZip[1];

  const afterStateZip = stripped.match(/\b[A-Za-z]{2}\s+(\d{5})(?:-\d{4})?\b/);
  if (afterStateZip) return afterStateZip[1];

  return null;
}

export function extractCityStateZip(query: string): string | null {
  const clean = (query || '').trim();
  if (!clean || !clean.includes(',')) return null;

  const stripped = clean.replace(/(?:,\s*|\s+)(?:USA|U\.S\.A\.|United States|US)\s*$/i, '').trim();
  const parts = stripped
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length < 2) return null;

  const first = parts[0];
  const looksLikeStreetLine =
    /^\d+\s+/.test(first) ||
    /\b(?:st|street|ave|avenue|rd|road|dr|drive|ln|lane|ct|court|blvd|boulevard|way|cir|circle|trl|trail|pkwy|parkway|hwy|highway|pl|place|rdg|ridge|pike|apt|suite|ste|unit|#)\b/i.test(
      first
    );

  if (!looksLikeStreetLine) return null;

  const tail = parts.slice(1).join(', ').trim();
  if (!tail || tail.toLowerCase() === stripped.toLowerCase()) return null;
  return tail;
}

export function matchesExpectedState(
  candidateState: string | null | undefined,
  expectedState: string | null
): boolean {
  if (!expectedState) return true;
  const candidateCode = normalizeStateCode(candidateState);
  if (!candidateCode) return false;
  return candidateCode === expectedState;
}

function looksLikeStreetAddress(query: string): boolean {
  const clean = query.trim();
  return /^\d+\s+\S+/.test(clean) || (/\d+/.test(clean) && clean.includes(','));
}

// Major US City & State Centroids fallback dictionary (state-scoped)
const US_LOCATIONS_FALLBACK: Record<string, { lat: number; lng: number; label: string; state: string }> = {
  // Texas
  dallas: { lat: 32.7767, lng: -96.7970, label: 'Dallas, TX', state: 'TX' },
  'fort worth': { lat: 32.7555, lng: -97.3308, label: 'Fort Worth, TX', state: 'TX' },
  arlington: { lat: 32.7357, lng: -97.1081, label: 'Arlington, TX', state: 'TX' },
  plano: { lat: 33.0198, lng: -96.6989, label: 'Plano, TX', state: 'TX' },
  irving: { lat: 32.8140, lng: -96.9489, label: 'Irving, TX', state: 'TX' },
  garland: { lat: 32.9126, lng: -96.6389, label: 'Garland, TX', state: 'TX' },
  houston: { lat: 29.7604, lng: -95.3698, label: 'Houston, TX', state: 'TX' },
  austin: { lat: 30.2672, lng: -97.7431, label: 'Austin, TX', state: 'TX' },
  'san antonio': { lat: 29.4241, lng: -98.4936, label: 'San Antonio, TX', state: 'TX' },
  'el paso': { lat: 31.7619, lng: -106.4850, label: 'El Paso, TX', state: 'TX' },
  'corpus christi': { lat: 27.8006, lng: -97.3964, label: 'Corpus Christi, TX', state: 'TX' },
  lubbock: { lat: 33.5779, lng: -101.8552, label: 'Lubbock, TX', state: 'TX' },
  laredo: { lat: 27.5036, lng: -99.5076, label: 'Laredo, TX', state: 'TX' },
  amarillo: { lat: 35.2220, lng: -101.8313, label: 'Amarillo, TX', state: 'TX' },

  // Midwest / Great Lakes
  chicago: { lat: 41.8781, lng: -87.6298, label: 'Chicago, IL', state: 'IL' },
  detroit: { lat: 42.3314, lng: -83.0458, label: 'Detroit, MI', state: 'MI' },
  indianapolis: { lat: 39.7684, lng: -86.1581, label: 'Indianapolis, IN', state: 'IN' },
  columbus: { lat: 39.9612, lng: -82.9988, label: 'Columbus, OH', state: 'OH' },
  cleveland: { lat: 41.4993, lng: -81.6944, label: 'Cleveland, OH', state: 'OH' },
  cincinnati: { lat: 39.1031, lng: -84.5120, label: 'Cincinnati, OH', state: 'OH' },
  milwaukee: { lat: 43.0389, lng: -87.9065, label: 'Milwaukee, WI', state: 'WI' },
  minneapolis: { lat: 44.9778, lng: -93.2650, label: 'Minneapolis, MN', state: 'MN' },
  'saint paul': { lat: 44.9537, lng: -93.0900, label: 'Saint Paul, MN', state: 'MN' },
  'kansas city': { lat: 39.0997, lng: -94.5786, label: 'Kansas City, MO', state: 'MO' },
  'st. louis': { lat: 38.6270, lng: -90.1994, label: 'St. Louis, MO', state: 'MO' },
  omaha: { lat: 41.2565, lng: -95.9345, label: 'Omaha, NE', state: 'NE' },
  'des moines': { lat: 41.5868, lng: -93.6250, label: 'Des Moines, IA', state: 'IA' },
  wichita: { lat: 37.6872, lng: -97.3301, label: 'Wichita, KS', state: 'KS' },

  // East Coast / Northeast
  'new york': { lat: 40.7128, lng: -74.0060, label: 'New York, NY', state: 'NY' },
  brooklyn: { lat: 40.6782, lng: -73.9442, label: 'Brooklyn, NY', state: 'NY' },
  queens: { lat: 40.7282, lng: -73.7949, label: 'Queens, NY', state: 'NY' },
  bronx: { lat: 40.8448, lng: -73.8648, label: 'Bronx, NY', state: 'NY' },
  'staten island': { lat: 40.5795, lng: -74.1502, label: 'Staten Island, NY', state: 'NY' },
  newark: { lat: 40.7357, lng: -74.1724, label: 'Newark, NJ', state: 'NJ' },
  'jersey city': { lat: 40.7178, lng: -74.0431, label: 'Jersey City, NJ', state: 'NJ' },
  philadelphia: { lat: 39.9526, lng: -75.1652, label: 'Philadelphia, PA', state: 'PA' },
  pittsburgh: { lat: 40.4406, lng: -79.9959, label: 'Pittsburgh, PA', state: 'PA' },
  boston: { lat: 42.3601, lng: -71.0589, label: 'Boston, MA', state: 'MA' },
  baltimore: { lat: 39.2904, lng: -76.6122, label: 'Baltimore, MD', state: 'MD' },
  washington: { lat: 38.9072, lng: -77.0369, label: 'Washington, DC', state: 'DC' },
  buffalo: { lat: 42.8864, lng: -78.8784, label: 'Buffalo, NY', state: 'NY' },
  rochester: { lat: 43.1566, lng: -77.6088, label: 'Rochester, NY', state: 'NY' },

  // South / Southeast
  atlanta: { lat: 33.7490, lng: -84.3880, label: 'Atlanta, GA', state: 'GA' },
  miami: { lat: 25.7617, lng: -80.1918, label: 'Miami, FL', state: 'FL' },
  orlando: { lat: 28.5383, lng: -81.3792, label: 'Orlando, FL', state: 'FL' },
  tampa: { lat: 27.9506, lng: -82.4572, label: 'Tampa, FL', state: 'FL' },
  jacksonville: { lat: 30.3322, lng: -81.6557, label: 'Jacksonville, FL', state: 'FL' },
  charlotte: { lat: 35.2271, lng: -80.8431, label: 'Charlotte, NC', state: 'NC' },
  raleigh: { lat: 35.7796, lng: -78.6382, label: 'Raleigh, NC', state: 'NC' },
  greensboro: { lat: 36.0726, lng: -79.7920, label: 'Greensboro, NC', state: 'NC' },
  nashville: { lat: 36.1627, lng: -86.7816, label: 'Nashville, TN', state: 'TN' },
  memphis: { lat: 35.1495, lng: -90.0490, label: 'Memphis, TN', state: 'TN' },
  louisville: { lat: 38.2527, lng: -85.7585, label: 'Louisville, KY', state: 'KY' },
  birmingham: { lat: 33.5186, lng: -86.8104, label: 'Birmingham, AL', state: 'AL' },
  mobile: { lat: 30.6954, lng: -88.0399, label: 'Mobile, AL', state: 'AL' },
  montgomery: { lat: 32.3792, lng: -86.3077, label: 'Montgomery, AL', state: 'AL' },
  huntsville: { lat: 34.7304, lng: -86.5861, label: 'Huntsville, AL', state: 'AL' },
  'new orleans': { lat: 29.9511, lng: -90.0715, label: 'New Orleans, LA', state: 'LA' },
  'baton rouge': { lat: 30.4515, lng: -91.1871, label: 'Baton Rouge, LA', state: 'LA' },
  'little rock': { lat: 34.7465, lng: -92.2896, label: 'Little Rock, AR', state: 'AR' },
  'oklahoma city': { lat: 35.4676, lng: -97.5164, label: 'Oklahoma City, OK', state: 'OK' },
  tulsa: { lat: 36.1540, lng: -95.9928, label: 'Tulsa, OK', state: 'OK' },

  // West / Southwest
  phoenix: { lat: 33.4484, lng: -112.0740, label: 'Phoenix, AZ', state: 'AZ' },
  tucson: { lat: 32.2226, lng: -110.9747, label: 'Tucson, AZ', state: 'AZ' },
  mesa: { lat: 33.4152, lng: -111.8315, label: 'Mesa, AZ', state: 'AZ' },
  scottsdale: { lat: 33.4942, lng: -111.9261, label: 'Scottsdale, AZ', state: 'AZ' },
  denver: { lat: 39.7392, lng: -104.9903, label: 'Denver, CO', state: 'CO' },
  'colorado springs': { lat: 38.8339, lng: -104.8214, label: 'Colorado Springs, CO', state: 'CO' },
  albuquerque: { lat: 35.0844, lng: -106.6504, label: 'Albuquerque, NM', state: 'NM' },
  'las vegas': { lat: 36.1699, lng: -115.1398, label: 'Las Vegas, NV', state: 'NV' },
  reno: { lat: 39.5296, lng: -119.8138, label: 'Reno, NV', state: 'NV' },
  'salt lake city': { lat: 40.7608, lng: -111.8910, label: 'Salt Lake City, UT', state: 'UT' },
  'los angeles': { lat: 34.0522, lng: -118.2437, label: 'Los Angeles, CA', state: 'CA' },
  'san diego': { lat: 32.7157, lng: -117.1611, label: 'San Diego, CA', state: 'CA' },
  'san jose': { lat: 37.3382, lng: -121.8863, label: 'San Jose, CA', state: 'CA' },
  'san francisco': { lat: 37.7749, lng: -122.4194, label: 'San Francisco, CA', state: 'CA' },
  fresno: { lat: 36.7468, lng: -119.7726, label: 'Fresno, CA', state: 'CA' },
  sacramento: { lat: 38.5816, lng: -121.4944, label: 'Sacramento, CA', state: 'CA' },
  oakland: { lat: 37.8044, lng: -122.2712, label: 'Oakland, CA', state: 'CA' },
  seattle: { lat: 47.6062, lng: -122.3321, label: 'Seattle, WA', state: 'WA' },
  portland: { lat: 45.5152, lng: -122.6784, label: 'Portland, OR', state: 'OR' },
};

function extractExpectedCity(query: string): string | null {
  const stripped = (query || '')
    .replace(/(?:,\s*|\s+)(?:USA|U\.S\.A\.|United States|US)\s*$/i, '')
    .trim();
  const parts = stripped
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2) return null;

  const idx = looksLikeStreetAddress(parts[0]) ? 1 : 0;
  const candidate = parts[idx];
  if (!candidate) return null;
  // Strip trailing state/zip if city+state share the final part (e.g. "Dallas TX 75201")
  const cleaned = candidate
    .replace(/\s+\d{5}(?:-\d{4})?\s*$/, '')
    .replace(/\s+[A-Za-z]{2}\s*$/, '')
    .trim()
    .toLowerCase();
  return cleaned.length >= 2 ? cleaned : null;
}

async function fetchJsonWithTimeout(
  url: string,
  timeoutMs: number,
  headers: Record<string, string> = {}
): Promise<any | null> {
  // Use IPv4 explicitly to avoid Node.js Happy Eyeballs 250ms IPv6->IPv4 abort on US Census / external endpoints
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: any) => {
      if (!settled) {
        settled = true;
        resolve(val);
      }
    };

    try {
      const req = https.get(
        url,
        {
          family: 4,
          timeout: timeoutMs,
          headers: { Accept: 'application/json', ...headers },
        },
        (res) => {
          if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
            res.resume();
            return finish(null);
          }
          const chunks: Buffer[] = [];
          res.on('data', (chunk) => chunks.push(chunk));
          res.on('end', () => {
            try {
              const raw = Buffer.concat(chunks).toString('utf8');
              finish(JSON.parse(raw));
            } catch {
              finish(null);
            }
          });
          res.on('error', () => finish(null));
        }
      );

      req.on('timeout', () => {
        req.destroy();
        finish(null);
      });
      req.on('error', () => finish(null));
    } catch {
      finish(null);
    }
  });
}

async function postJsonWithTimeout(
  url: string,
  bodyObj: unknown,
  headers: Record<string, string> = {},
  timeoutMs: number = 6000
): Promise<any | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: any) => {
      if (!settled) {
        settled = true;
        resolve(val);
      }
    };

    try {
      const parsed = new URL(url);
      const payload = JSON.stringify(bodyObj);
      const req = https.request(
        {
          hostname: parsed.hostname,
          port: parsed.port || 443,
          path: parsed.pathname + parsed.search,
          method: 'POST',
          family: 4,
          timeout: timeoutMs,
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(payload),
            Accept: 'application/json',
            ...headers,
          },
        },
        (res) => {
          if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
            res.resume();
            return finish(null);
          }
          const chunks: Buffer[] = [];
          res.on('data', (chunk) => chunks.push(chunk));
          res.on('end', () => {
            try {
              const raw = Buffer.concat(chunks).toString('utf8');
              finish(JSON.parse(raw));
            } catch {
              finish(null);
            }
          });
          res.on('error', () => finish(null));
        }
      );

      req.on('timeout', () => {
        req.destroy();
        finish(null);
      });
      req.on('error', () => finish(null));
      req.write(payload);
      req.end();
    } catch {
      finish(null);
    }
  });
}

function matchesExpectedCity(
  candidatePlaces: Array<string | null | undefined>,
  expectedCity: string | null,
  expectedZip: string | null
): boolean {
  if (!expectedCity || expectedZip) return true;
  const nonEmpty = candidatePlaces
    .map((p) => (p || '').trim().toLowerCase())
    .filter(Boolean);
  if (nonEmpty.length === 0) return true;
  return nonEmpty.some((p) => p.includes(expectedCity) || expectedCity.includes(p));
}

async function queryNominatim(
  q: string,
  expectedState: string | null,
  expectedZip: string | null = null,
  precisionOverride: GeocodePrecision | null = null,
  providerName: string = 'nominatim'
): Promise<GeocodeResult | null> {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=4&countrycodes=us&addressdetails=1&q=${encodeURIComponent(q)}`;
  const data = await fetchJsonWithTimeout(url, 6000, {
    'User-Agent': 'WinGrow-Preservation-Platform/1.0 (winbdo-support@winbridgebd.com)',
  });

  if (!Array.isArray(data) || data.length === 0) return null;

  const expectedCity = extractExpectedCity(q);

  for (const item of data) {
    const lat = parseFloat(item.lat);
    const lng = parseFloat(item.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

    const addr = item.address || {};
    const candidateState = addr.state || addr['ISO3166-2-lvl4'] || null;
    if (!matchesExpectedState(candidateState, expectedState)) continue;

    if (
      !matchesExpectedCity(
        [addr.city, addr.town, addr.village, addr.hamlet, addr.municipality, addr.suburb, addr.borough, addr.city_district],
        expectedCity,
        expectedZip
      )
    ) {
      continue;
    }

    const derivedPrecision: GeocodePrecision =
      precisionOverride ||
      (addr.house_number ? 'rooftop' : addr.road ? 'street' : addr.postcode && !addr.city && !addr.town ? 'zip' : 'city');

    return {
      lat,
      lng,
      displayName: item.display_name || q,
      precision: derivedPrecision,
      provider: providerName,
    };
  }

  return null;
}

/**
 * Geocode a US address string to { lat, lng, displayName, precision, provider }.
 * Uses 6-tier cascading lookup (Census -> Nominatim -> Photon -> City/State -> ZIP -> Offline Dictionary).
 * Returns null if no reliable US match can be determined.
 */
export async function geocodeAddress(address: string): Promise<GeocodeResult | null> {
  const clean = (address || '').trim();
  if (!clean || clean.length < 2) return null;

  const expectedState = extractUsState(clean);
  const expectedZip = extractUsZip(clean);
  const strippedCountry = clean.replace(/(?:,\s*|\s+)(?:USA|U\.S\.A\.|United States|US)\s*$/i, '').trim();

  // Tier 0: Google Maps Geocoding API (Essentials Tier, primary when server key is configured)
  const googleKey = getGoogleMapsServerKey();
  if (googleKey) {
    const googleUrl = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(
      strippedCountry
    )}&components=country:US&key=${encodeURIComponent(googleKey)}`;
    const googleData = await fetchJsonWithTimeout(googleUrl, 6000);

    if (googleData?.status === 'OK' && Array.isArray(googleData.results) && googleData.results.length > 0) {
      for (const res of googleData.results) {
        const lat = Number(res?.geometry?.location?.lat);
        const lng = Number(res?.geometry?.location?.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

        const components: Array<{ short_name?: string; types?: string[] }> = Array.isArray(res?.address_components)
          ? res.address_components
          : [];
        const stateComp = components.find((c) => c.types?.includes('administrative_area_level_1'));
        const stateCode = stateComp?.short_name || null;
        if (!matchesExpectedState(stateCode, expectedState)) continue;

        const locType = res?.geometry?.location_type || '';
        const types: string[] = Array.isArray(res?.types) ? res.types : [];
        const precision: GeocodePrecision =
          locType === 'ROOFTOP'
            ? 'rooftop'
            : locType === 'RANGE_INTERPOLATED'
            ? 'street'
            : locType === 'GEOMETRIC_CENTER'
            ? types.includes('route') || types.includes('street_address')
              ? 'street'
              : 'city'
            : types.includes('postal_code')
            ? 'zip'
            : 'city';

        return {
          lat,
          lng,
          displayName: res.formatted_address || clean,
          precision,
          provider: 'google-geocoding',
        };
      }
    }
  }

  // Tier 1: US Census Bureau Geocoder (Rooftop / TIGER street interpolation for US street addresses)
  if (looksLikeStreetAddress(strippedCountry)) {
    const censusUrl = `https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address=${encodeURIComponent(
      strippedCountry
    )}&benchmark=Public_AR_Current&format=json`;
    const censusData = await fetchJsonWithTimeout(censusUrl, 6000, {
      'User-Agent': 'WinGrow-Preservation-Platform/1.0',
    });

    const matches = censusData?.result?.addressMatches;
    if (Array.isArray(matches) && matches.length > 0) {
      for (const m of matches) {
        const lat = Number(m?.coordinates?.y);
        const lng = Number(m?.coordinates?.x);
        const stateCode = m?.addressComponents?.state || null;
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        if (!matchesExpectedState(stateCode, expectedState)) continue;
        return {
          lat,
          lng,
          displayName: m.matchedAddress || clean,
          precision: 'rooftop',
          provider: 'us-census',
        };
      }
    }
  }

  // Tier 2: OpenStreetMap Nominatim (full address query, US-scoped & state-validated)
  const nomFull = await queryNominatim(strippedCountry, expectedState, expectedZip, null, 'nominatim');
  if (nomFull) return nomFull;

  // Tier 3: Photon (Komoot) with US bounding box & state validation
  const photonUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(
    strippedCountry
  )}&limit=3&bbox=-179.15,18.91,-66.93,71.39`;
  const photonData = await fetchJsonWithTimeout(photonUrl, 5000, {
    'User-Agent': 'WinGrow-Preservation-Platform/1.0',
  });

  const expectedCity = extractExpectedCity(strippedCountry);

  if (Array.isArray(photonData?.features)) {
    for (const feat of photonData.features) {
      const coords = feat?.geometry?.coordinates;
      const props = feat?.properties || {};
      if (!Array.isArray(coords) || coords.length < 2) continue;
      if (props.countrycode && props.countrycode !== 'US' && props.country !== 'United States') continue;

      const lng = Number(coords[0]);
      const lat = Number(coords[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      if (!matchesExpectedState(props.state, expectedState)) continue;
      if (
        !matchesExpectedCity(
          [props.city, props.town, props.village, props.district, props.locality],
          expectedCity,
          expectedZip
        )
      ) {
        continue;
      }

      const precision: GeocodePrecision = props.housenumber
        ? 'rooftop'
        : props.street
        ? 'street'
        : props.postcode && !props.city
        ? 'zip'
        : 'city';

      const labelParts = [
        props.housenumber && props.street ? `${props.housenumber} ${props.street}` : props.name || props.street,
        props.city || props.town || props.village || props.county,
        [props.state, props.postcode].filter(Boolean).join(' '),
      ].filter(Boolean);

      return {
        lat,
        lng,
        displayName: labelParts.length > 0 ? labelParts.join(', ') : clean,
        precision,
        provider: 'photon',
      };
    }
  }

  // Tier 4: Nominatim City / State / ZIP fallback (strips unrecognized rural street line)
  const cityStateZip = extractCityStateZip(strippedCountry);
  if (cityStateZip) {
    const nomCity = await queryNominatim(cityStateZip, expectedState, expectedZip, 'city', 'nominatim-city');
    if (nomCity) return nomCity;
  }

  // Tier 5: US ZIP Code lookup via Zippopotam + Nominatim postalcode fallback
  if (expectedZip) {
    const zipData = await fetchJsonWithTimeout(`https://api.zippopotam.us/us/${expectedZip}`, 4000);
    const place = Array.isArray(zipData?.places) ? zipData.places[0] : null;
    if (place) {
      const lat = parseFloat(place.latitude);
      const lng = parseFloat(place.longitude);
      const stateAbbr = place['state abbreviation'] || place.state || null;
      if (Number.isFinite(lat) && Number.isFinite(lng) && matchesExpectedState(stateAbbr, expectedState)) {
        const placeName = [place['place name'], stateAbbr, expectedZip].filter(Boolean).join(', ');
        return {
          lat,
          lng,
          displayName: `${placeName} (ZIP Area)`,
          precision: 'zip',
          provider: 'zippopotam',
        };
      }
    }

    const postalUrl = `https://nominatim.openstreetmap.org/search?postalcode=${encodeURIComponent(
      expectedZip
    )}&country=US&format=json&limit=2&addressdetails=1`;
    const postalData = await fetchJsonWithTimeout(postalUrl, 5000, {
      'User-Agent': 'WinGrow-Preservation-Platform/1.0 (winbdo-support@winbridgebd.com)',
    });
    if (Array.isArray(postalData)) {
      for (const item of postalData) {
        const lat = parseFloat(item.lat);
        const lng = parseFloat(item.lon);
        const candidateState = item?.address?.state || item?.address?.['ISO3166-2-lvl4'] || null;
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        if (!matchesExpectedState(candidateState, expectedState)) continue;
        return {
          lat,
          lng,
          displayName: item.display_name || `ZIP ${expectedZip}`,
          precision: 'zip',
          provider: 'nominatim-zip',
        };
      }
    }
  }

  // Tier 6: Offline US Major City Centroids (strict word-boundary & state-conflict guard)
  const fallbackTarget = cityStateZip || (!looksLikeStreetAddress(strippedCountry) ? strippedCountry : '');
  if (fallbackTarget) {
    const sortedCities = Object.entries(US_LOCATIONS_FALLBACK).sort((a, b) => b[0].length - a[0].length);
    for (const [cityName, coords] of sortedCities) {
      if (expectedState && coords.state !== expectedState) continue;
      const escaped = cityName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const wordRe = new RegExp(`\\b${escaped}\\b`, 'i');
      if (wordRe.test(fallbackTarget)) {
        return {
          lat: coords.lat,
          lng: coords.lng,
          displayName: `${coords.label} (City Area)`,
          precision: 'approx',
          provider: 'offline-city',
        };
      }
    }
  }

  // No match — never return a fake Dallas fallback
  return null;
}

/**
 * Fetches actual road route between two points using Google Routes API (Essentials Tier)
 * with automatic fallback to OSRM and Haversine estimates.
 * Returns actual highway driving distance in miles, duration, and [lat, lng] polyline coordinates.
 */
export async function fetchRoadRoute(
  originLat: number,
  originLng: number,
  destLat: number,
  destLng: number
): Promise<{
  roadDistanceMiles: number;
  durationMinutes: number;
  durationFormatted: string;
  routeCoordinates: [number, number][];
  summary?: string;
  provider?: string;
} | null> {
  // Primary: Google Routes API v2 (computeRoutes - Essentials Tier / TRAFFIC_UNAWARE)
  const googleKey = getGoogleMapsServerKey();
  if (googleKey) {
    const googleRouteData = await postJsonWithTimeout(
      'https://routes.googleapis.com/directions/v2:computeRoutes',
      {
        origin: { location: { latLng: { latitude: originLat, longitude: originLng } } },
        destination: { location: { latLng: { latitude: destLat, longitude: destLng } } },
        travelMode: 'DRIVE',
        routingPreference: 'TRAFFIC_UNAWARE',
      },
      {
        'X-Goog-Api-Key': googleKey,
        'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.description',
      },
      6000
    );

    const gRoute = Array.isArray(googleRouteData?.routes) ? googleRouteData.routes[0] : null;
    if (gRoute && gRoute.distanceMeters != null) {
      const meters = Number(gRoute.distanceMeters) || 0;
      const seconds = parseGoogleDurationSeconds(gRoute.duration);
      const miles = Math.round((meters / 1609.344) * 10) / 10;
      const mins = Math.round(seconds / 60);
      const decoded = gRoute.polyline?.encodedPolyline
        ? decodeGooglePolyline(gRoute.polyline.encodedPolyline)
        : ([
            [originLat, originLng],
            [destLat, destLng],
          ] as [number, number][]);

      return {
        roadDistanceMiles: miles,
        durationMinutes: mins,
        durationFormatted: formatDriveTime(mins),
        routeCoordinates: decoded.length > 0 ? decoded : [[originLat, originLng], [destLat, destLng]],
        summary: gRoute.description || '',
        provider: 'google-routes',
      };
    }
  }

  // Fallback 1: Free OSRM
  const url = `https://router.project-osrm.org/route/v1/driving/${originLng},${originLat};${destLng},${destLat}?overview=full&geometries=geojson`;
  const data = await fetchJsonWithTimeout(url, 6000, {
    'User-Agent': 'WinGrow-Preservation-Routing/1.0',
  });

  if (data?.code === 'Ok' && Array.isArray(data.routes) && data.routes.length > 0) {
    const route = data.routes[0];
    const meters = route.distance || 0;
    const seconds = route.duration || 0;
    const miles = Math.round((meters / 1609.344) * 10) / 10;
    const mins = Math.round(seconds / 60);

    // Convert OSRM GeoJSON [lng, lat] to [lat, lng]
    const rawCoords: [number, number][] = route.geometry?.coordinates || [];
    const leafCoords: [number, number][] = rawCoords.map(([lng, lat]) => [lat, lng]);

    return {
      roadDistanceMiles: miles,
      durationMinutes: mins,
      durationFormatted: formatDriveTime(mins),
      routeCoordinates: leafCoords,
      summary: route.legs?.[0]?.summary || '',
      provider: 'osrm-fallback',
    };
  }

  // Fallback 2: Use Haversine distance with standard 1.25 road tortuosity factor
  const straight = haversineDistanceMiles(originLat, originLng, destLat, destLng);
  const estRoadMiles = Math.round(straight * 1.25 * 10) / 10;
  const estMins = estimateDriveTimeMinutes(estRoadMiles);

  return {
    roadDistanceMiles: estRoadMiles,
    durationMinutes: estMins,
    durationFormatted: formatDriveTime(estMins),
    routeCoordinates: [
      [originLat, originLng],
      [destLat, destLng],
    ],
    summary: 'Estimated Road Travel',
    provider: 'estimated',
  };
}

/**
 * Fetches actual road distances and travel times for multiple destinations in a batch call
 * using Google Routes API computeRouteMatrix (Essentials Tier), falling back to OSRM and Haversine.
 */
export async function fetchRoadDistancesMatrix(
  originLat: number,
  originLng: number,
  destinations: Array<{ id: number; lat: number; lng: number }>
): Promise<Record<number, { roadDistanceMiles: number; durationMinutes: number; durationFormatted: string }>> {
  const result: Record<number, { roadDistanceMiles: number; durationMinutes: number; durationFormatted: string }> = {};

  if (!destinations || destinations.length === 0) return result;

  // Primary: Google Routes API v2 computeRouteMatrix (Essentials Tier / TRAFFIC_UNAWARE)
  const googleKey = getGoogleMapsServerKey();
  if (googleKey) {
    const matrixData = await postJsonWithTimeout(
      'https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix',
      {
        origins: [
          { waypoint: { location: { latLng: { latitude: originLat, longitude: originLng } } } },
        ],
        destinations: destinations.map((d) => ({
          waypoint: { location: { latLng: { latitude: d.lat, longitude: d.lng } } },
        })),
        travelMode: 'DRIVE',
        routingPreference: 'TRAFFIC_UNAWARE',
      },
      {
        'X-Goog-Api-Key': googleKey,
        'X-Goog-FieldMask': 'originIndex,destinationIndex,duration,distanceMeters,status,condition',
      },
      6000
    );

    if (Array.isArray(matrixData) && matrixData.length > 0) {
      let populated = 0;
      for (const entry of matrixData) {
        const dest = destinations[Number(entry?.destinationIndex)];
        if (!dest) continue;
        if (entry?.condition === 'ROUTE_EXISTS' && entry?.distanceMeters != null) {
          const meters = Number(entry.distanceMeters) || 0;
          const seconds = parseGoogleDurationSeconds(entry.duration);
          const miles = Math.round((meters / 1609.344) * 10) / 10;
          const mins = Math.round(seconds / 60);
          result[dest.id] = {
            roadDistanceMiles: miles,
            durationMinutes: mins,
            durationFormatted: formatDriveTime(mins),
          };
          populated++;
        }
      }
      if (populated > 0) {
        return result;
      }
    }
  }

  // Fallback 1: OSRM batch matrix
  const coordsStr = [
    `${originLng},${originLat}`,
    ...destinations.map((d) => `${d.lng},${d.lat}`),
  ].join(';');

  const url = `https://router.project-osrm.org/table/v1/driving/${coordsStr}?sources=0&annotations=distance,duration`;
  const data = await fetchJsonWithTimeout(url, 6000, {
    'User-Agent': 'WinGrow-Preservation-Routing/1.0',
  });

  if (data?.code === 'Ok' && Array.isArray(data.distances) && data.distances[0]) {
    destinations.forEach((dest, idx) => {
      const meters = data.distances[0][idx + 1];
      const seconds = data.durations?.[0]?.[idx + 1] || 0;
      if (meters !== null && meters !== undefined) {
        const miles = Math.round((meters / 1609.344) * 10) / 10;
        const mins = Math.round(seconds / 60);
        result[dest.id] = {
          roadDistanceMiles: miles,
          durationMinutes: mins,
          durationFormatted: formatDriveTime(mins),
        };
      }
    });
    return result;
  }

  // Fallback 2: Haversine estimate if both Google & OSRM fail
  destinations.forEach((dest) => {
    const straight = haversineDistanceMiles(originLat, originLng, dest.lat, dest.lng);
    const estRoadMiles = Math.round(straight * 1.25 * 10) / 10;
    const estMins = estimateDriveTimeMinutes(estRoadMiles);
    result[dest.id] = {
      roadDistanceMiles: estRoadMiles,
      durationMinutes: estMins,
      durationFormatted: formatDriveTime(estMins),
    };
  });

  return result;
}
