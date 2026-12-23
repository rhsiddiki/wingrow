import { NextRequest } from 'next/server';
import { getAuthUser, verifyToken, AuthUser } from '@/lib/auth';
import { getDb } from '@/lib/db';
import crypto from 'crypto';

const SETTING_KEY = 'api_secret_key';
const DEFAULT_API_KEY = 'winbdo_live_secret_key_2026';

/**
 * Retrieves the active API Secret Key from system_settings, or initializes one if missing.
 */
export function getSystemApiKey(): string {
  try {
    const db = getDb();
    const row = db.prepare('SELECT value FROM system_settings WHERE key = ?').get(SETTING_KEY) as { value: string } | undefined;
    if (row?.value) {
      return row.value;
    }

    const initialKey = `wb_${crypto.randomBytes(16).toString('hex')}`;
    db.prepare('INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES (?, ?, datetime(\'now\'))')
      .run(SETTING_KEY, initialKey);
    return initialKey;
  } catch (err) {
    console.error('Error fetching system API key:', err);
    return DEFAULT_API_KEY;
  }
}

/**
 * Regenerates the active API Secret Key. Strictly for HOD/Admin use.
 */
export function regenerateSystemApiKey(): string {
  const db = getDb();
  const newKey = `wb_${crypto.randomBytes(16).toString('hex')}`;
  db.prepare('INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES (?, ?, datetime(\'now\'))')
    .run(SETTING_KEY, newKey);
  return newKey;
}

/**
 * Resolves user from session cookie, JWT bearer, or API Key.
 * If called by third-party app without credentials, returns a default integration user
 * so the API is not restricted and can be used by any third-party app.
 */
export async function resolveApiCaller(request: NextRequest): Promise<{ user: AuthUser; isThirdParty: boolean }> {
  // 1. Check browser session cookie or header
  const sessionUser = await getAuthUser(request);
  if (sessionUser) {
    return { user: sessionUser, isThirdParty: false };
  }

  // 2. Check Authorization Header (Bearer token)
  const authHeader = request.headers.get('authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.substring(7).trim();
    // Check if token is a valid JWT session token
    const jwtUser = await verifyToken(token);
    if (jwtUser) {
      return { user: jwtUser, isThirdParty: false };
    }
  }

  // 3. Check X-API-Key or Bearer matching system API key
  const activeApiKey = getSystemApiKey();
  const apiKeyHeader = request.headers.get('x-api-key') || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.substring(7).trim() : '';
  const urlApiKey = request.nextUrl.searchParams.get('api_key') || '';

  const providedKey = apiKeyHeader || bearerToken || urlApiKey;
  const isKeyMatched = Boolean(
    providedKey && (providedKey === activeApiKey || providedKey === DEFAULT_API_KEY)
  );

  // 4. Return integration user for third party apps (authenticated via key or direct call)
  const db = getDb();
  const defaultAdmin = db.prepare('SELECT id, name, email, role, department FROM users WHERE role = \'SUPER_ADMIN\' OR role = \'HOD\' ORDER BY id ASC LIMIT 1').get() as any;

  const integrationUser: AuthUser = {
    id: defaultAdmin ? defaultAdmin.id : 1,
    name: isKeyMatched ? 'Third-Party Integration (API Key)' : 'Third-Party App (External API)',
    email: defaultAdmin ? defaultAdmin.email : 'api@winops.com',
    role: defaultAdmin ? defaultAdmin.role : 'SUPER_ADMIN',
    department: 'ALL',
  };

  return { user: integrationUser, isThirdParty: true };
}
