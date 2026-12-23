import { getDb, getSetting } from '@/lib/db';
import { getUtcMinus5DateTimeStr } from '@/lib/timezone';
import { extractStateFromAddress } from '@/lib/stateParser';
import { enqueueWorkOrderSpam, extractBestEffortWoFields, looksLikeWorkOrderMessage, markSpamImportedByWoNumber, normalizeParsedWoNumber } from '@/lib/spamQueue';

let cachedToken: { token: string; expiresAt: number } | null = null;

export async function getAzureGraphToken(): Promise<string> {
  const now = Date.now();
  if (cachedToken && cachedToken.expiresAt > now + 60000) {
    return cachedToken.token;
  }

  const tenantId = process.env.AZURE_TENANT_ID || '2fd6ec37-10d6-4161-bd34-975632a7e8f5';
  const clientId = process.env.AZURE_CLIENT_ID || 'e4126c49-36a7-4db3-afd7-9c99a035ba1f';
  const clientSecret = process.env.AZURE_CLIENT_SECRET || 'Qfy8Q~iYwAOorzH5F7nwxeBzRg21N0duV13r5bFZ';

  const tokenUrl = `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`;

  const params = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    scope: 'https://graph.microsoft.com/.default',
    grant_type: 'client_credentials',
  });

  const response = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Failed to obtain Azure token: ${err}`);
  }

  const data = await response.json();
  const token = data.access_token;
  const expiresIn = (data.expires_in || 3600) * 1000;

  cachedToken = {
    token,
    expiresAt: now + expiresIn,
  };

  return token;
}

export function htmlToFormattedText(html: string): string {
  if (!html) return '';
  return html
    .replace(/<br\s*[\/]?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
    .replace(/<(p|div|tr|li|h[1-6])[^>]*>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
}

export function splitTeamsMessageIntoWOBlocks(rawMessage: string): string[] {
  const formatted = htmlToFormattedText(rawMessage);
  // Match headers like "WO Number:", "WO #:", "Work Order:", "Work Order Number:"
  const headerRegex = /(?:^|\n)\s*(?:(?:wo|work\s*order)(?:\s*number|\s*#)?|wo\s*id)[\s:#]+/gi;
  const matches = [...formatted.matchAll(headerRegex)];
  if (matches.length <= 1) return [formatted];

  const blocks: string[] = [];
  for (let i = 0; i < matches.length; i++) {
    const start = matches[i].index!;
    const end = (i + 1 < matches.length) ? matches[i + 1].index! : formatted.length;
    blocks.push(formatted.slice(start, end).trim());
  }
  return blocks;
}

/**
 * Collapses repeated parenthesized email suffixes and formats `Name (email)` cleanly once.
 */
export function formatSenderWithEmail(sender: string, email?: string | null): string {
  const clean = (sender || 'Teams Member')
    .replace(/\s*(\([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\))(?:\s*\1)+/gi, ' $1')
    .replace(/\s+/g, ' ')
    .trim();
  const cleanEmail = (email || '').trim();
  if (!cleanEmail) return clean;
  if (clean.toLowerCase().includes(cleanEmail.toLowerCase())) return clean;
  return `${clean} (${cleanEmail})`;
}

export function normalizeDateString(d: string | null | undefined): string | null {
  if (!d) return null;
  const s = d.trim();
  // YYYY-M-D or YYYY-MM-DD
  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    const y = isoMatch[1];
    const m = isoMatch[2].padStart(2, '0');
    const day = isoMatch[3].padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  // MM/DD/YYYY or M/D/YYYY
  const usMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (usMatch) {
    const m = usMatch[1].padStart(2, '0');
    const day = usMatch[2].padStart(2, '0');
    const y = usMatch[3];
    return `${y}-${m}-${day}`;
  }
  return s;
}

export function levenshtein(a: string, b: string): number {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  const d: number[][] = [];
  for (let i = 0; i <= m; i++) d[i] = [i];
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + cost
      );
    }
  }
  return d[m][n];
}

const NOISE_WORDS = new Set([
  'llc', 'inc', 'corp', 'corporation', 'ltd', 'limited', 'co', 'company',
  'group', 'services', 'service', 'holdings', 'holding', 'properties',
  'property', 'solutions', 'solution', 'the', 'and', 'management', 'mgmt',
  'preservation', 'contracting', 'field', 'home', 'maintenance', 'repair', 'repairs'
]);

export const KNOWN_LLC_ALIASES: Record<string, string[]> = {
  prime: ['prime', 'prime home preservation', 'prime home preservation llc', 'prime home', 'prime preservation', 'prime preservation llc'],
  goldbrick: ['goldbrick', 'goldbrick contracting services', 'goldbrick contracting', 'goldbrick services', 'goldbrick contracting services llc'],
  credence: ['credence', 'credence contracting service co', 'credence contracting service', 'credence contracting', 'credence service co', 'credence service'],
  edify: ['edify', 'edify home preservation service', 'edify home preservation', 'edify home', 'edify preservation'],
  expert: ['expert', 'expert home services llc', 'expert home services', 'expert home', 'expert services'],
  ezze: ['ezze', 'ezze field services inc', 'ezze field services', 'ezze field', 'ezze services'],
  rentafix: ['rentafix', 'rentafix property management llc', 'rentafix property management', 'rentafix property'],
  homeguard: ['homeguard', 'home guard', 'homeguard preservation', 'homeguard services'],
  americare: ['americare', 'americare property services'],
  znz: ['znz', 'znz ppw', 'z n z'],
  'r&r': ['r&r', 'r and r', 'rnr', 'r & r', 'r and r llc', 'r&r llc'],
};

export const KNOWN_CLIENT_ALIASES: Record<string, string[]> = {
  'five brothers': ['five brothers', '5 brothers', '5bros', '5-bros', '5 bros', 'fivebros', 'z fbros', 'z.fbros', 'fbros', 'fivebrothers', 'z.fbros llc', '5 brothers llc'],
  'first allegiance': ['first allegiance', 'firstallegiance', 'first alligence', 'firstalligence', 'f allegiance', 'f.allegiance', 'f. allegiance', 'fallegiance'],
  'mcs': ['mcs', 'm.c.s', 'm c s', 'mortgage contracting services'],
  'cyprexx': ['cyprexx', 'cyprex', 'cyprexx services'],
  'altisource': ['altisource', 'alti source'],
  'acme corporation': ['acme corporation', 'acme corp', 'acme'],
  'ssps': ['ssps', 's.s.p.s', 's s p s', 'spss'],
  'zvn': ['zvn', 'z.v.n', 'z v n'],
};

const ALL_ALIAS_MAPS = [KNOWN_LLC_ALIASES, KNOWN_CLIENT_ALIASES];

export function cleanEntityString(s: string): string {
  return (s || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\brnr\b/g, 'r and r')
    .replace(/\b5\s*brothers\b/g, 'five brothers')
    .replace(/\bacme\s*corp\b/g, 'acme corporation')
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getEntitySignificantWords(s: string): string[] {
  return cleanEntityString(s).split(' ').filter(w => w.length > 0 && !NOISE_WORDS.has(w));
}

export function findMatchingEntity<T extends { id: number; name: string }>(
  input: string | null | undefined,
  entities: T[]
): T | null {
  if (!input || !input.trim()) return null;
  const raw = input.trim().toLowerCase();
  const cln = cleanEntityString(input);
  const words = getEntitySignificantWords(input);

  // 1. Direct or normalized exact match
  for (const item of entities) {
    const itemCln = cleanEntityString(item.name);
    if (raw === item.name.toLowerCase() || cln === itemCln) return item;
  }

  // 2. Known Alias Clusters (bidirectional: 'Prime' <-> 'Prime Home Preservation' etc.)
  for (const aliasMap of ALL_ALIAS_MAPS) {
    for (const [clusterKey, aliases] of Object.entries(aliasMap)) {
      const inputInCluster = aliases.some(a => {
        const aCln = cleanEntityString(a);
        return aCln === cln || cln.includes(aCln) || aCln.includes(cln);
      });

      if (inputInCluster) {
        for (const item of entities) {
          const itemCln = cleanEntityString(item.name);
          const itemInCluster = aliases.some(a => {
            const aCln = cleanEntityString(a);
            return aCln === itemCln || itemCln.includes(aCln) || aCln.includes(itemCln);
          });
          if (itemInCluster) {
            return item;
          }
        }
      }
    }
  }

  // 3. Substring / inclusion (e.g. 'Rentafix Property Management LLC' contains 'Rentafix', or 'Rentafix' in DB matches)
  for (const item of entities) {
    const itemCln = cleanEntityString(item.name);
    if (cln.includes(itemCln) || (itemCln.length >= 3 && itemCln.includes(cln))) {
      return item;
    }
  }

  // 4. Significant words match & typo tolerance
  if (words.length > 0) {
    for (const item of entities) {
      const itemWords = getEntitySignificantWords(item.name);
      // Direct word match
      const hasMatch = words.some(w => itemWords.includes(w));
      if (hasMatch) return item;

      // Fuzzy typo match on significant words
      for (const w of words) {
        for (const iw of itemWords) {
          const maxDist = (w.length <= 4 || iw.length <= 4) ? 1 : 2;
          if (levenshtein(w, iw) <= maxDist) return item;
        }
      }
    }
  }

  return null;
}

export function findEntityInText<T extends { id: number; name: string }>(
  text: string | null | undefined,
  entities: T[]
): T | null {
  if (!text) return null;
  const clean = cleanEntityString(text);

  // 1. Check known alias clusters in text (e.g. text has 'Prime Home Preservation' and DB has 'Prime', or vice versa)
  for (const item of entities) {
    const itemCln = cleanEntityString(item.name);
    for (const aliasMap of ALL_ALIAS_MAPS) {
      for (const [clusterKey, aliases] of Object.entries(aliasMap)) {
        const itemInCluster = aliases.some(a => {
          const aCln = cleanEntityString(a);
          return aCln === itemCln || itemCln.includes(aCln) || aCln.includes(itemCln);
        });
        if (itemInCluster) {
          for (const a of aliases) {
            const aCln = cleanEntityString(a);
            if (aCln.length >= 3) {
              const escaped = aCln.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
              const regex = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
              if (regex.test(clean) || text.toLowerCase().includes(a.toLowerCase())) {
                return item;
              }
            }
          }
        }
      }
    }
  }

  // 2. Exact item name in text
  const sorted = [...entities].sort((a, b) => b.name.length - a.name.length);
  for (const item of sorted) {
    const itemName = item.name.trim().toLowerCase();
    const escaped = itemName.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
    const regex = new RegExp(`(^|[^a-zA-Z0-9])${escaped}([^a-zA-Z0-9]|$)`, 'i');
    if (regex.test(text)) {
      return item;
    }
  }

  // 3. Significant words search in text
  for (const item of sorted) {
    const sigWords = getEntitySignificantWords(item.name);
    for (const w of sigWords) {
      if (w.length >= 4) {
        const escaped = w.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        const regex = new RegExp(`(^|[^a-zA-Z0-9])${escaped}([^a-zA-Z0-9]|$)`, 'i');
        if (regex.test(text)) {
          return item;
        }
      }
    }
  }
  return null;
}

export function parseTeamsMessage(rawMessage: string) {
  let wo_number: string | null = null;
  let address: string | null = null;
  let clientName: string | null = null;
  let llcName: string | null = null;
  let ppw: string | null = null;
  let ppw_date: string | null = null;
  let due_date: string | null = null;
  let priority: 'Low' | 'Medium' | 'High' | 'Urgent' | null = null;

  // Format HTML body with newline preservation
  const cleanText = htmlToFormattedText(rawMessage);

  // Words that cannot be WO numbers
  const INVALID_WO_WORDS = new Set([
    'WO', 'WORK', 'ORDER', 'NUMBER', 'STATUS', 'DETAILS', 'NEW',
    'IMPORT', 'EXPORT', 'CHECK', 'TEST', 'TESTING', 'ALERT',
    'CHAT', 'BOT', 'CHANNEL', 'MESSAGE', 'GROUP', 'UPDATE',
    'RECEIVED', 'DISPATCH', 'FILE', 'HELP', 'INFO', 'LOG',
    'VERIFICATION', 'NOTE', 'REQUEST', 'SUBMITTED', 'PENDING',
    'NA', 'NONE', 'TBD', 'UNKNOWN', 'ADDRESS', 'CLIENT',
    'LLC', 'PRIORITY', 'WINTERIZATION', 'SECURING', 'GRASS', 'SNOW'
  ]);

  // Parse WO Number (explicitly-labelled tokens allow leading #, spaced-hyphen suffixes like "EPHG3961 - 1" / "EPHG4100 - BA", and pure-alpha codes like #TGJXZQG)
  let explicitLabelMatch = false;
  let match = cleanText.match(/(?:wo\s*number|wo\s*#|work\s*order\s*number|work\s*order\s*#|wo\s*id)[ \t:#]+(#?[A-Za-z0-9\-]{3,}(?:[ \t]*[-–—][ \t]*[A-Za-z0-9]{1,8}(?:[ \t]+[0-9]{1,3})?(?![ \t]*:))*)/i);
  if (match) {
    const cleanedExplicit = normalizeParsedWoNumber(match[1]);
    if (cleanedExplicit && !INVALID_WO_WORDS.has(cleanedExplicit.toUpperCase())) {
      explicitLabelMatch = true;
      match = [match[0], cleanedExplicit];
    } else {
      match = null;
    }
  }
  if (!match || INVALID_WO_WORDS.has(match[1].toUpperCase())) {
    const woPatternMatch = cleanText.match(/\b(WO-[A-Za-z0-9\-]+)\b/i) || cleanText.match(/\b(WO\d+[\-A-Za-z0-9]*)\b/i);
    if (woPatternMatch) {
      match = woPatternMatch;
      explicitLabelMatch = false;
    }
  }
  if (!match || INVALID_WO_WORDS.has(match[1].toUpperCase())) {
    const directNumberMatch = cleanText.match(/\b([A-Za-z]{1,3}\d{4,}|\d{6,}(?:-\d+)?)\b/);
    if (directNumberMatch) {
      match = directNumberMatch;
      explicitLabelMatch = false;
    }
  }
  if (!match || INVALID_WO_WORDS.has(match[1].toUpperCase())) {
    const fallbackMatch = cleanText.match(/(?:work\s*order|wo)[ \t:#]+(#?[A-Za-z0-9\-]{3,}(?:[ \t]*[-–—][ \t]*[A-Za-z0-9]{1,8}(?:[ \t]+[0-9]{1,3})?(?![ \t]*:))*)/i);
    if (fallbackMatch) {
      const cleanedFallback = normalizeParsedWoNumber(fallbackMatch[1]);
      if (cleanedFallback && !INVALID_WO_WORDS.has(cleanedFallback.toUpperCase()) && (/\d/.test(cleanedFallback) || /^[A-Za-z]{5,14}$/.test(cleanedFallback))) {
        match = [fallbackMatch[0], cleanedFallback];
        explicitLabelMatch = true;
      }
    }
  }
  if (match) {
    const candidate = normalizeParsedWoNumber(match[1]);
    const hasDigit = /\d/.test(candidate);
    const isExplicitAlphaCode = explicitLabelMatch && /^[A-Za-z]{5,14}$/.test(candidate);
    if (candidate && !INVALID_WO_WORDS.has(candidate.toUpperCase()) && (hasDigit || isExplicitAlphaCode)) {
      wo_number = candidate;
    }
  }

  // Parse Address (line-by-line aware for multi-line addresses, standalone headers, or bounded single-line)
  const lines = cleanText.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const addrPrefixMatch = line.match(/^(?:address|location)[\s:]*(.*)$/i);
    if (addrPrefixMatch) {
      const combinedParts: string[] = [];
      const inlineAddr = addrPrefixMatch[1].replace(/^(?:client|customer|llc|company|entity|ppw|due|priority|approval|amount|inv)\b.*$/i, '').trim();
      if (inlineAddr) {
        combinedParts.push(inlineAddr);
      }
      
      for (let j = i + 1; j < lines.length; j++) {
        const next = lines[j].trim();
        if (!next) continue;
        const isNextKey = /^(?:client|customer|llc|company|entity|work\s*type|job\s*type|ppw|due|priority|approval|wo|inv|order)[\s:#]/i.test(next);
        if (isNextKey) break;
        combinedParts.push(next);
      }

      if (combinedParts.length > 0) {
        address = combinedParts.join(', ').replace(/,\s*,/g, ',').replace(/\s+/g, ' ').trim();
        break;
      }
    }
  }
  if (!address) {
    match = cleanText.match(/(?:address|location)[\s:]+(.+?)(?=\s*(?:\b(?:client|customer|llc|company|entity|ppw|due|priority|approval|amount|inv)\b|$))/i);
    if (match) address = match[1].trim();
  }

  // Parse Client
  match = cleanText.match(/(?:client|customer)[\s:]+([^,\n\r]+?)(?=\s*(?:,|;|\b(?:llc|company|entity|ppw|due|priority|address|work\s*type|approval|amount)\b|\n|\r|$))/i);
  if (!match) match = cleanText.match(/(?:client|customer)[\s:]+([^\n\r]+)/i);
  if (match) clientName = match[1].trim();

  // Parse LLC
  match = cleanText.match(/(?:llc|company|entity)[\s:]+([^,\n\r]+?)(?=\s*(?:,|;|\b(?:client|customer|ppw|due|priority|address|work\s*type|approval|amount)\b|\n|\r|$))/i);
  if (!match) match = cleanText.match(/(?:llc|company|entity)[\s:]+([^\n\r]+)/i);
  if (match) llcName = match[1].trim();

  // Parse PPW (do not match "PPW Created Date" or "PPW Date")
  match = cleanText.match(/(?:^|\n)\s*(?:ppw|paperwork)(?!\s*(?:created\s*date|created|date))[\s:#]+([^,\n\r;]+?)(?=\s*(?:\b(?:created|date|due|priority|approval|amount|client|llc)\b|$))/i);
  if (!match) {
    match = cleanText.match(/(?:ppw|paperwork)(?!\s*(?:created\s*date|created|date))[\s:#]+([^,\n\r;]+?)(?=\s*(?:\b(?:created|date|due|priority|approval|amount|client|llc)\b|$))/i);
  }
  if (match && !/^(?:created|date)$/i.test(match[1].trim())) {
    ppw = match[1].trim();
  }

  // Parse PPW Date
  match = cleanText.match(/(?:ppw\s*(?:created\s*date|created|date))[\s:]+([^,\n\r;]+?)(?=\s*(?:\b(?:due|priority|approval|amount|client|llc)\b|$))/i);
  if (match) ppw_date = normalizeDateString(match[1].trim());

  // Parse Due Date
  match = cleanText.match(/(?:due\s*date|due)[\s:]+([^,\n\r;]+?)(?=\s*(?:\b(?:priority|approval|amount|ppw|client|llc)\b|$))/i);
  if (match) due_date = normalizeDateString(match[1].trim());

  // Parse Priority
  match = cleanText.match(/(?:priority)[\s:]+(low|medium|high|urgent)/i);
  if (match) {
    const p = match[1].toLowerCase();
    priority = (p.charAt(0).toUpperCase() + p.slice(1)) as any;
  }

  // Parse Work Type
  let work_type = 'Bid Request';
  match = cleanText.match(/(?:work\s*type|job\s*type|order\s*type|worktype)[\s:]+([^\n\r,;]+)/i);
  if (match) {
    const wt = match[1].trim();
    if (/bid\s*approval/i.test(wt)) {
      work_type = 'Bid Approval';
    } else if (/bid\s*request/i.test(wt)) {
      work_type = 'Bid Request';
    } else if (wt) {
      work_type = wt;
    }
  } else {
    if (/\bbid\s*approval\b/i.test(cleanText)) {
      work_type = 'Bid Approval';
    } else if (/\bbid\s*request\b/i.test(cleanText)) {
      work_type = 'Bid Request';
    }
  }

  // Parse Invoice Amount / Approval Amount
  let invoice_amount: number | null = null;
  let amountMatch = cleanText.match(/(?:approval\s*amount|approved\s*amount|invoice\s*amount|inv\s*amount|invoice\s*total|invoice\s*amt|approved\s*inv|invoice)[\s:#]*\$?\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)/i);
  if (!amountMatch) {
    amountMatch = cleanText.match(/(?:amount|total)[\s:#]*\$?\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)/i);
  }
  if (!amountMatch && work_type === 'Bid Approval') {
    amountMatch = cleanText.match(/\$\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)/);
  }
  if (amountMatch) {
    const num = parseFloat(amountMatch[1].replace(/,/g, ''));
    if (!isNaN(num)) {
      invoice_amount = num;
    }
  }

  return {
    wo_number,
    address,
    clientName,
    llcName,
    ppw,
    ppw_date,
    due_date,
    priority,
    work_type,
    invoice_amount,
    cleanText,
  };
}

export function findUserBySender(sender: string, senderEmail?: string, rawText?: string): { user: { id: number; name: string; email: string; role: string }; matchedBy: string; email: string } | null {
  const db = getDb();
  let candidateEmail = (senderEmail || '').trim();

  // If senderEmail wasn't explicitly provided, check if sender string contains an email address
  if (!candidateEmail && sender) {
    const emailMatch = sender.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
    if (emailMatch) {
      candidateEmail = emailMatch[1].trim();
    }
  }

  // Also check raw message text for explicit sender / from / bdo email
  if (!candidateEmail && rawText) {
    const bodyEmailMatch = rawText.match(/(?:sender|from|by|assigned to|bdo|user)[\s:]*([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/i);
    if (bodyEmailMatch) {
      candidateEmail = bodyEmailMatch[1].trim();
    }
  }

  // 1. Try exact email match
  if (candidateEmail) {
    const user = db.prepare('SELECT id, name, email, role FROM users WHERE LOWER(TRIM(email)) = LOWER(TRIM(?))').get(candidateEmail) as any;
    if (user) return { user, matchedBy: 'email', email: candidateEmail };
  }

  // 2. Try matching display name or email prefix directly from sender
  if (sender) {
    const cleanName = sender.replace(/<[^>]+>/g, '').replace(/\([^)]+\)/g, '').trim();
    if (cleanName) {
      const userByName = db.prepare('SELECT id, name, email, role FROM users WHERE LOWER(TRIM(name)) = LOWER(TRIM(?))').get(cleanName) as any;
      if (userByName) return { user: userByName, matchedBy: 'name', email: userByName.email };

      const userByPrefix = db.prepare('SELECT id, name, email, role FROM users WHERE LOWER(email) LIKE ?').get(`${cleanName.toLowerCase()}@%`) as any;
      if (userByPrefix) return { user: userByPrefix, matchedBy: 'prefix', email: userByPrefix.email };

      // 3. Fuzzy typo match on user name (e.g. Pete Erickson vs Pete Ericson)
      const allUsers = db.prepare('SELECT id, name, email, role FROM users').all() as any[];
      for (const u of allUsers) {
        const uCln = u.name.toLowerCase().replace(/[^a-z0-9]/g, '');
        const senderCln = cleanName.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (levenshtein(uCln, senderCln) <= 2) {
          return { user: u, matchedBy: 'fuzzy-name', email: u.email };
        }
      }
    }
  }

  return null;
}

export async function sendWebhookMessage(webhookUrl: string, messageText: string): Promise<{ success: boolean; error?: string }> {
  if (!webhookUrl || !webhookUrl.trim()) {
    return { success: false, error: 'No webhook URL provided' };
  }

  try {
    // Attempt 1: Modern Teams Workflows (Adaptive Card payload)
    const adaptivePayload = {
      type: 'message',
      attachments: [
        {
          contentType: 'application/vnd.microsoft.card.adaptive',
          content: {
            type: 'AdaptiveCard',
            $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
            version: '1.4',
            body: [
              {
                type: 'TextBlock',
                text: messageText,
                wrap: true,
              },
            ],
          },
        },
      ],
    };

    let res = await fetch(webhookUrl.trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(adaptivePayload),
    });

    if (res.ok) {
      return { success: true };
    }

    // Attempt 2: Classic simple text payload
    const textPayload = { text: messageText };
    res = await fetch(webhookUrl.trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(textPayload),
    });

    if (res.ok) {
      return { success: true };
    }

    const err = await res.text();
    return { success: false, error: `Webhook rejected (${res.status}): ${err}` };
  } catch (err: any) {
    return { success: false, error: `Webhook request failed: ${err.message}` };
  }
}

export async function sendTeamsChatMessage(
  chatId: string,
  messageText: string
): Promise<{ success: boolean; method?: 'webhook' | 'graph'; error?: string }> {
  const webhookUrl = getSetting('teams_webhook_url', '') || process.env.TEAMS_WEBHOOK_URL || '';

  // 1. If Teams Webhook URL is configured, try posting via Webhook first
  if (webhookUrl) {
    const webhookRes = await sendWebhookMessage(webhookUrl, messageText);
    if (webhookRes.success) {
      console.log('Successfully posted Teams chat message via Webhook');
      return { success: true, method: 'webhook' };
    }
    console.warn('Teams Webhook send failed, falling back to Graph API:', webhookRes.error);
  }

  // 2. Try Microsoft Graph API
  const cleanId = extractThreadId(chatId || getSetting('teams_chat_id', '') || process.env.TEAMS_GROUP_CHAT_ID || '');
  if (!cleanId) {
    return {
      success: false,
      error: 'No target Teams Chat ID or Webhook URL configured.',
    };
  }

  try {
    const token = await getAzureGraphToken();
    const url = `https://graph.microsoft.com/v1.0/chats/${encodeURIComponent(cleanId)}/messages`;

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        body: {
          contentType: 'text',
          content: messageText,
        },
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      let friendlyError = `Graph API error (${response.status}): ${errText}`;
      if (response.status === 403 && (errText.includes('Missing role permissions') || errText.includes('Forbidden'))) {
        friendlyError = `Microsoft Graph API requires application permission 'ChatMessage.Send.All' on Azure App 'RnD WO Import Automation' (ID: ${process.env.AZURE_CLIENT_ID || 'e4126c49-36a7-4db3-afd7-9c99a035ba1f'}). Please add 'ChatMessage.Send.All' with Admin Consent in Azure Portal, or configure a Teams Webhook URL in WinGrow settings.`;
      }
      console.warn('sendTeamsChatMessage failed:', friendlyError);
      return { success: false, error: friendlyError };
    }

    console.log('Successfully posted Teams chat message via Microsoft Graph API');
    return { success: true, method: 'graph' };
  } catch (error: any) {
    console.warn('sendTeamsChatMessage exception:', error.message);
    return { success: false, error: error.message };
  }
}

export async function sendTeamsChannelMessage(
  teamId: string,
  channelId: string,
  messageText: string
): Promise<{ success: boolean; method?: 'webhook' | 'graph'; error?: string }> {
  const webhookUrl = getSetting('teams_webhook_url', '') || process.env.TEAMS_WEBHOOK_URL || '';
  if (webhookUrl) {
    const webhookRes = await sendWebhookMessage(webhookUrl, messageText);
    if (webhookRes.success) return { success: true, method: 'webhook' };
  }

  try {
    const token = await getAzureGraphToken();
    const cleanTeamId = teamId.trim();
    const cleanChannelId = extractThreadId(channelId);
    const url = `https://graph.microsoft.com/v1.0/teams/${cleanTeamId}/channels/${encodeURIComponent(cleanChannelId)}/messages`;

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        body: {
          contentType: 'text',
          content: messageText,
        },
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      return { success: false, error: `Graph API channel send error (${response.status}): ${errText}` };
    }

    return { success: true, method: 'graph' };
  } catch (error: any) {
    console.warn('Graph API channel send exception:', error.message);
    return { success: false, error: error.message };
  }
}

async function ingestSingleWO(
  sender: string,
  rawMessage: string,
  senderEmail?: string,
  explicitFields?: {
    wo_number?: string;
    address?: string;
    clientName?: string;
    llcName?: string;
    ppw?: string;
    ppw_date?: string;
    due_date?: string;
    priority?: 'Low' | 'Medium' | 'High' | 'Urgent';
    work_type?: string;
    invoice_amount?: number | null;
  },
  chatId?: string,
  options?: {
    skipErrorNotification?: boolean;
    isWatcherRetry?: boolean;
  }
) {
  const db = getDb();
  const parsed = parseTeamsMessage(rawMessage);

  // Apply explicit overrides if provided
  if (explicitFields) {
    if (explicitFields.wo_number) parsed.wo_number = explicitFields.wo_number;
    if (explicitFields.address) parsed.address = explicitFields.address;
    if (explicitFields.clientName) parsed.clientName = explicitFields.clientName;
    if (explicitFields.llcName) parsed.llcName = explicitFields.llcName;
    if (explicitFields.ppw) parsed.ppw = explicitFields.ppw;
    if (explicitFields.ppw_date) parsed.ppw_date = explicitFields.ppw_date;
    if (explicitFields.due_date) parsed.due_date = explicitFields.due_date;
    if (explicitFields.priority) parsed.priority = explicitFields.priority;
    if (explicitFields.work_type) parsed.work_type = explicitFields.work_type;
    if (explicitFields.invoice_amount !== undefined) parsed.invoice_amount = explicitFields.invoice_amount;
  }

  // If message doesn't have a valid WO number, capture WO-like malformed dispatches into Spam, otherwise ignore chat banter
  if (!parsed.wo_number) {
    if (looksLikeWorkOrderMessage(parsed.cleanText)) {
      const bestEffort = extractBestEffortWoFields(rawMessage);
      const userMatchPre = findUserBySender(sender, senderEmail, parsed.cleanText);
      const senderDisplay = formatSenderWithEmail(sender, userMatchPre?.user.email || senderEmail);
      let insertedMsgId: number | null = null;
      if (!options?.isWatcherRetry) {
        const msgInsert = db.prepare(`
          INSERT INTO teams_messages (sender, raw_message, parsed_wo_number, action_taken)
          VALUES (?, ?, ?, 'rejected')
        `).run(senderDisplay, parsed.cleanText, bestEffort.parsed_wo_number || null);
        insertedMsgId = Number(msgInsert.lastInsertRowid);
      }

      const spamRes = enqueueWorkOrderSpam(db, {
        department: 'PRESERVATION',
        source: 'MS_TEAMS',
        sender: senderDisplay,
        sender_email: senderEmail || userMatchPre?.email || null,
        raw_message: parsed.cleanText,
        failure_reason: bestEffort.parsed_wo_number
          ? `Non-standard or invalid WO Number format ("${bestEffort.parsed_wo_number}")`
          : 'Missing or unparsed WO Number in Teams dispatch',
        parsed_wo_number: bestEffort.parsed_wo_number,
        parsed_address: bestEffort.parsed_address || parsed.address,
        parsed_client_name: bestEffort.parsed_client_name || parsed.clientName,
        parsed_llc_name: bestEffort.parsed_llc_name || parsed.llcName,
        parsed_work_type: bestEffort.parsed_work_type || parsed.work_type,
        parsed_invoice_amount: bestEffort.parsed_invoice_amount ?? parsed.invoice_amount,
        parsed_ppw: bestEffort.parsed_ppw || parsed.ppw,
        parsed_ppw_date: bestEffort.parsed_ppw_date || parsed.ppw_date,
        parsed_due_date: bestEffort.parsed_due_date || parsed.due_date,
        parsed_priority: bestEffort.parsed_priority || parsed.priority || 'Medium',
        teams_message_id: insertedMsgId,
        chat_id: chatId || null,
      });

      return {
        success: false,
        action: 'spam' as const,
        spam_id: spamRes.id,
        wo_number: bestEffort.parsed_wo_number || undefined,
        message: 'Work order message could not be parsed cleanly and was quarantined in the Spam / Failed Imports folder.',
      };
    }

    db.prepare(`
      INSERT INTO teams_messages (sender, raw_message, parsed_wo_number, action_taken)
      VALUES (?, ?, NULL, 'ignored')
    `).run(sender, parsed.cleanText);

    return {
      success: true,
      action: 'skipped' as const,
      message: 'No valid Work Order number found in message (chat message recorded).',
    };
  }

  const wo_number = parsed.wo_number;
  const address = parsed.address || 'Address pending verification from MS Teams';
  const priority = parsed.priority || 'Medium';

  // Check if this is a child work order (e.g. "4285147-1", "EPHG3961-1", "EPHG4100-BA", "WO-100-C1")
  let parentWoId: number | null = null;
  let childScope: string | null = null;
  const childMatch = wo_number.match(/^(.+?)[-_](?:[cC])?([A-Za-z0-9]{1,8})$/);
  if (childMatch) {
    const parentWoNumberCandidate = childMatch[1].trim();
    const parentRow = db.prepare('SELECT id, wo_number, department FROM work_orders WHERE wo_number = ?').get(parentWoNumberCandidate) as { id: number; wo_number: string; department: string } | undefined;
    if (parentRow) {
      parentWoId = parentRow.id;
      childScope = parsed.work_type || `Child Order ${childMatch[2]}`;
      console.log(`[Teams Import] Detected child work order "${wo_number}" -> Linked to Parent WO "${parentRow.wo_number}" (ID: ${parentRow.id})`);
    }
  }

  // Fetch Preservation clients and LLCs (including active status so deactivated ones are recognized and blocked for new WOs)
  const existingClients = db.prepare(
    "SELECT id, name, COALESCE(active, 1) as active FROM clients WHERE department = 'PRESERVATION' OR department IS NULL"
  ).all() as { id: number; name: string; active: number }[];
  const existingLlcs = db.prepare(
    "SELECT id, name, COALESCE(active, 1) as active FROM llcs WHERE department = 'PRESERVATION' OR department IS NULL"
  ).all() as { id: number; name: string; active: number }[];

  // Auto-assign: match sender email/name to a user in the system
  const userMatch = findUserBySender(sender, senderEmail, parsed.cleanText);
  const mentionName = userMatch?.user?.name || sender.replace(/<[^>]+>/g, '').replace(/\([^)]+\)/g, '').trim() || sender;
  const mentionTag = `@${mentionName}`;

  // Client matching (with short forms and typo tolerance)
  let matchedClient: { id: number; name: string; active: number } | null = null;
  let unmatchedClientName: string | null = null;

  if (parsed.clientName && parsed.clientName.trim()) {
    matchedClient = findMatchingEntity(parsed.clientName, existingClients);
    if (!matchedClient) {
      unmatchedClientName = parsed.clientName.trim();
    }
  } else {
    matchedClient = findEntityInText(parsed.cleanText, existingClients);
  }

  // LLC matching (with short forms and typo tolerance)
  let matchedLlc: { id: number; name: string; active: number } | null = null;
  let unmatchedLlcName: string | null = null;

  if (parsed.llcName && parsed.llcName.trim()) {
    matchedLlc = findMatchingEntity(parsed.llcName, existingLlcs);
    if (!matchedLlc) {
      unmatchedLlcName = parsed.llcName.trim();
    }
  } else {
    matchedLlc = findEntityInText(parsed.cleanText, existingLlcs);
  }

  // Fallback: If LLC not resolved yet, infer from sender CRO's assigned Preservation LLC
  if (!matchedLlc && userMatch?.user?.id) {
    const assignedLlcs = db.prepare(`
      SELECT l.id, l.name, COALESCE(l.active, 1) as active
      FROM llc_cro_assignments lca
      JOIN llcs l ON lca.llc_id = l.id
      WHERE lca.cro_id = ? AND (l.department = 'PRESERVATION' OR l.department IS NULL)
    `).all(userMatch.user.id) as { id: number; name: string; active: number }[];

    if (assignedLlcs.length === 1) {
      matchedLlc = assignedLlcs[0];
      unmatchedLlcName = null;
      console.log(`[Teams Import] Inferred LLC "${matchedLlc.name}" from sender CRO "${userMatch.user.name}"`);
    } else if (assignedLlcs.length > 1) {
      const foundInText = findEntityInText(parsed.cleanText, assignedLlcs);
      if (foundInText) {
        matchedLlc = foundInText;
        unmatchedLlcName = null;
      } else {
        matchedLlc = assignedLlcs.find(l => l.active === 1) || assignedLlcs[0];
        unmatchedLlcName = null;
      }
    }
  }

  const formattedSender = formatSenderWithEmail(sender, userMatch?.user.email || senderEmail);

  const queueTeamsSpam = (reason: string, teamsMsgId?: number | null) => {
    return enqueueWorkOrderSpam(db, {
      department: 'PRESERVATION',
      source: 'MS_TEAMS',
      sender: formattedSender,
      sender_email: senderEmail || userMatch?.email || null,
      raw_message: parsed.cleanText,
      failure_reason: reason,
      parsed_wo_number: wo_number,
      parsed_address: parsed.address || null,
      parsed_client_name: parsed.clientName || matchedClient?.name || null,
      parsed_llc_name: parsed.llcName || matchedLlc?.name || null,
      parsed_work_type: parsed.work_type || 'Bid Request',
      parsed_invoice_amount: parsed.invoice_amount ?? null,
      parsed_ppw: parsed.ppw || null,
      parsed_ppw_date: parsed.ppw_date || null,
      parsed_due_date: parsed.due_date || null,
      parsed_priority: parsed.priority || 'Medium',
      teams_message_id: teamsMsgId ?? null,
      chat_id: chatId || null,
    });
  };

  // Reject and notify if Client or LLC specified but not present in the system
  if (unmatchedClientName || unmatchedLlcName) {
    let errorMessage = '';
    let spamReason = '';
    if (unmatchedClientName && unmatchedLlcName) {
      errorMessage = `${mentionTag} Error: Client "${unmatchedClientName}" and LLC "${unmatchedLlcName}" need to be created in the system, they are not present. Please contact HOD.`;
      spamReason = `Unmatched Client "${unmatchedClientName}" and LLC "${unmatchedLlcName}"`;
    } else if (unmatchedClientName) {
      errorMessage = `${mentionTag} Error: Client "${unmatchedClientName}" needs to be created in the system, it is not present. Please contact HOD.`;
      spamReason = `Unmatched Client "${unmatchedClientName}"`;
    } else {
      errorMessage = `${mentionTag} Error: LLC "${unmatchedLlcName}" needs to be created in the system, it is not present. Please contact HOD.`;
      spamReason = `Unmatched LLC "${unmatchedLlcName}"`;
    }

    // Record incoming rejected message in teams_messages (skip duplicate logging if watcher check)
    let insertedMsgId: number | null = null;
    if (!options?.isWatcherRetry) {
      const ins = db.prepare(`
        INSERT INTO teams_messages (sender, raw_message, parsed_wo_number, action_taken)
        VALUES (?, ?, ?, 'rejected')
      `).run(formattedSender, parsed.cleanText, wo_number);
      insertedMsgId = Number(ins.lastInsertRowid);
    }

    queueTeamsSpam(spamReason, insertedMsgId);

    let sendResult: { success: boolean; method?: 'webhook' | 'graph'; error?: string } = { success: false, error: 'Skipped notification during watcher check' };
    if (!options?.skipErrorNotification) {
      // Attempt to send error message to Microsoft Teams chat
      const targetChatId = chatId || getSetting('teams_chat_id', '') || process.env.TEAMS_GROUP_CHAT_ID || '';
      sendResult = await sendTeamsChatMessage(targetChatId, errorMessage);

      // Record automated bot error reply in teams_messages with delivery status
      db.prepare(`
        INSERT INTO teams_messages (sender, raw_message, parsed_wo_number, action_taken, delivery_status, delivery_error)
        VALUES (?, ?, ?, 'error', ?, ?)
      `).run(
        'WinGrow Bot',
        errorMessage,
        wo_number,
        sendResult.success ? 'delivered' : 'failed',
        sendResult.success ? null : (sendResult.error || 'Failed to post to Teams chat')
      );
    }

    return {
      success: false,
      action: 'error' as const,
      wo_number,
      error: errorMessage,
      message: errorMessage,
      unmatchedClient: unmatchedClientName,
      unmatchedLlc: unmatchedLlcName,
      teamsDelivery: sendResult,
    };
  }

  const existing = db.prepare('SELECT * FROM work_orders WHERE wo_number = ?').get(wo_number) as any;

  // Block creating NEW work orders when matched Client or LLC is deactivated (existing WOs remain workable!)
  if (!existing && ((matchedClient && matchedClient.active === 0) || (matchedLlc && matchedLlc.active === 0))) {
    const blockedReasons: string[] = [];
    if (matchedClient && matchedClient.active === 0) {
      blockedReasons.push(`Client "${matchedClient.name}" is deactivated`);
    }
    if (matchedLlc && matchedLlc.active === 0) {
      blockedReasons.push(`LLC "${matchedLlc.name}" is deactivated`);
    }
    const spamReason = blockedReasons.join(' & ');
    const errorMessage = `${mentionTag} Blocked: ${spamReason}. New work order ${wo_number} was not imported (quarantined in Spam / Failed Imports).`;

    let insertedMsgId: number | null = null;
    if (!options?.isWatcherRetry) {
      const ins = db.prepare(`
        INSERT INTO teams_messages (sender, raw_message, parsed_wo_number, action_taken)
        VALUES (?, ?, ?, 'rejected')
      `).run(formattedSender, parsed.cleanText, wo_number);
      insertedMsgId = Number(ins.lastInsertRowid);
    }

    queueTeamsSpam(spamReason, insertedMsgId);

    let sendResult: { success: boolean; method?: 'webhook' | 'graph'; error?: string } = { success: false, error: 'Skipped notification during watcher check' };
    if (!options?.skipErrorNotification) {
      const targetChatId = chatId || getSetting('teams_chat_id', '') || process.env.TEAMS_GROUP_CHAT_ID || '';
      sendResult = await sendTeamsChatMessage(targetChatId, errorMessage);
      db.prepare(`
        INSERT INTO teams_messages (sender, raw_message, parsed_wo_number, action_taken, delivery_status, delivery_error)
        VALUES (?, ?, ?, 'error', ?, ?)
      `).run(
        'WinGrow Bot',
        errorMessage,
        wo_number,
        sendResult.success ? 'delivered' : 'failed',
        sendResult.success ? null : (sendResult.error || 'Failed to post to Teams chat')
      );
    }

    return {
      success: false,
      action: 'error' as const,
      wo_number,
      error: errorMessage,
      message: errorMessage,
      deactivatedClient: matchedClient?.active === 0 ? matchedClient.name : null,
      deactivatedLlc: matchedLlc?.active === 0 ? matchedLlc.name : null,
      teamsDelivery: sendResult,
    };
  }

  // RULE: If there is no match with client or LLC in the teams message don't create the WO, send an error message.
  if (!existing && (!matchedClient || !matchedLlc)) {
    let errorMessage = '';
    let spamReason = '';
    if (!matchedClient && !matchedLlc) {
      const cTxt = parsed.clientName ? `Client "${parsed.clientName}"` : 'Client';
      const lTxt = parsed.llcName ? `LLC "${parsed.llcName}"` : 'LLC';
      errorMessage = `${mentionTag} Error: Neither ${cTxt} nor ${lTxt} matched any registered entity in the system. Work order ${wo_number} was not created. Both a valid registered Client and LLC are required. Please contact HOD.`;
      spamReason = `Missing/unmatched ${cTxt} and ${lTxt}`;
    } else if (!matchedClient) {
      const cTxt = parsed.clientName ? `Client "${parsed.clientName}"` : 'Client';
      errorMessage = `${mentionTag} Error: ${cTxt} is not registered in the system. Work order ${wo_number} was not created. Please contact HOD.`;
      spamReason = `Missing/unmatched ${cTxt}`;
    } else {
      const lTxt = parsed.llcName ? `LLC "${parsed.llcName}"` : 'LLC';
      errorMessage = `${mentionTag} Error: ${lTxt} is not registered in the system. Work order ${wo_number} was not created. Please contact HOD.`;
      spamReason = `Missing/unmatched ${lTxt}`;
    }

    // Record incoming rejected message in teams_messages (skip duplicate logging if watcher check)
    let insertedMsgId: number | null = null;
    if (!options?.isWatcherRetry) {
      const ins = db.prepare(`
        INSERT INTO teams_messages (sender, raw_message, parsed_wo_number, action_taken)
        VALUES (?, ?, ?, 'rejected')
      `).run(formattedSender, parsed.cleanText, wo_number);
      insertedMsgId = Number(ins.lastInsertRowid);
    }

    queueTeamsSpam(spamReason, insertedMsgId);

    let sendResult: { success: boolean; method?: 'webhook' | 'graph'; error?: string } = { success: false, error: 'Skipped notification during watcher check' };
    if (!options?.skipErrorNotification) {
      // Attempt to send error message to Microsoft Teams chat
      const targetChatId = chatId || getSetting('teams_chat_id', '') || process.env.TEAMS_GROUP_CHAT_ID || '';
      sendResult = await sendTeamsChatMessage(targetChatId, errorMessage);

      // Record automated bot error reply in teams_messages with delivery status
      db.prepare(`
        INSERT INTO teams_messages (sender, raw_message, parsed_wo_number, action_taken, delivery_status, delivery_error)
        VALUES (?, ?, ?, 'error', ?, ?)
      `).run(
        'WinGrow Bot',
        errorMessage,
        wo_number,
        sendResult.success ? 'delivered' : 'failed',
        sendResult.success ? null : (sendResult.error || 'Failed to post to Teams chat')
      );
    }

    return {
      success: false,
      action: 'error' as const,
      wo_number,
      error: errorMessage,
      message: errorMessage,
      unmatchedClient: !matchedClient ? (parsed.clientName || 'Not specified') : null,
      unmatchedLlc: !matchedLlc ? (parsed.llcName || 'Not specified') : null,
      teamsDelivery: sendResult,
    };
  }

  // Resolve Client ID
  let clientId: number;
  if (matchedClient) {
    clientId = matchedClient.id;
  } else if (existing) {
    clientId = existing.client_id;
  } else {
    clientId = existingClients[0]?.id || 1;
  }

  // Resolve LLC ID
  let llcId: number | null = null;
  if (matchedLlc) {
    llcId = matchedLlc.id;
  } else if (existing) {
    llcId = existing.llc_id;
  }

  if (existing) {
    // CHECK IF DATA DIFFERS OR IS IDENTICAL
    const diffs: string[] = [];

    const newAddress = (parsed.address && parsed.address !== 'Address pending verification from MS Teams') ? parsed.address : null;
    if (newAddress && newAddress !== existing.address) {
      diffs.push(`address: "${existing.address}" -> "${newAddress}"`);
    }

    if (matchedClient && matchedClient.id !== existing.client_id && matchedClient.active !== 0) {
      diffs.push(`client_id: ${existing.client_id} -> ${matchedClient.id} (${matchedClient.name})`);
    }

    if (matchedLlc && matchedLlc.id !== existing.llc_id && matchedLlc.active !== 0) {
      diffs.push(`llc_id: ${existing.llc_id} -> ${matchedLlc.id} (${matchedLlc.name})`);
    }

    if (parsed.priority && parsed.priority !== existing.priority) {
      diffs.push(`priority: "${existing.priority}" -> "${parsed.priority}"`);
    }

    if (parsed.work_type && parsed.work_type !== existing.work_type) {
      diffs.push(`work_type: "${existing.work_type}" -> "${parsed.work_type}"`);
    }

    if (parsed.invoice_amount !== null && parsed.invoice_amount !== undefined && Number(parsed.invoice_amount) !== Number(existing.invoice_amount)) {
      diffs.push(`invoice_amount: ${existing.invoice_amount} -> ${parsed.invoice_amount}`);
    }

    if (parsed.ppw && parsed.ppw !== existing.ppw) {
      diffs.push(`ppw: "${existing.ppw}" -> "${parsed.ppw}"`);
    } else if (existing.ppw === 'Created' && !parsed.ppw) {
      diffs.push(`ppw: "${existing.ppw}" -> null`);
    }

    if (parentWoId && parentWoId !== existing.parent_wo_id) {
      diffs.push(`parent_wo_id: ${existing.parent_wo_id} -> ${parentWoId}`);
    }

    if (childScope && childScope !== existing.child_scope) {
      diffs.push(`child_scope: "${existing.child_scope}" -> "${childScope}"`);
    }

    if (parsed.ppw_date && parsed.ppw_date !== existing.ppw_date) {
      diffs.push(`ppw_date: "${existing.ppw_date}" -> "${parsed.ppw_date}"`);
    }

    if (parsed.due_date && parsed.due_date !== existing.due_date) {
      diffs.push(`due_date: "${existing.due_date}" -> "${parsed.due_date}"`);
    }

    // IF CANCELLED: Cannot be edited or worked on again
    if (existing.status === 'Cancelled') {
      db.prepare(`
        INSERT INTO teams_messages (sender, raw_message, parsed_wo_number, action_taken)
        VALUES (?, ?, ?, 'ignored')
      `).run(formattedSender, parsed.cleanText, wo_number);

      return {
        success: false,
        action: 'ignored' as const,
        wo_number,
        wo_id: existing.id,
        message: `Work Order ${wo_number} is Cancelled and cannot be edited.`,
      };
    }

    // IF IDENTICAL: Ignore and do not update
    if (diffs.length === 0) {
      db.prepare(`
        INSERT INTO teams_messages (sender, raw_message, parsed_wo_number, action_taken)
        VALUES (?, ?, ?, 'ignored')
      `).run(formattedSender, parsed.cleanText, wo_number);

      return {
        success: true,
        action: 'ignored' as const,
        wo_number,
        wo_id: existing.id,
        message: `Work Order ${wo_number} already exists with identical data. Ignored.`,
      };
    }

    // IF DIFFERENT: Update existing work order with corrected data
    const updatedAddress = newAddress || existing.address;
    const updatedClientId = (matchedClient && (matchedClient.active !== 0 || matchedClient.id === existing.client_id)) ? matchedClient.id : existing.client_id;
    const updatedLlcId = (matchedLlc && (matchedLlc.active !== 0 || matchedLlc.id === existing.llc_id)) ? matchedLlc.id : existing.llc_id;
    const updatedPpw = (parsed.ppw && parsed.ppw !== 'Created')
      ? parsed.ppw
      : (existing.ppw === 'Created' ? null : (parsed.ppw !== undefined ? parsed.ppw : existing.ppw));
    const updatedParentWoId = parentWoId !== null ? parentWoId : existing.parent_wo_id;
    const updatedChildScope = childScope !== null ? childScope : existing.child_scope;
    const updatedPpwDate = parsed.ppw_date || existing.ppw_date;
    const updatedDueDate = parsed.due_date || existing.due_date;
    const updatedPriority = parsed.priority || existing.priority;
    const updatedWorkType = parsed.work_type || existing.work_type || 'Bid Request';
    const updatedInvoiceAmount = (parsed.invoice_amount !== null && parsed.invoice_amount !== undefined) ? parsed.invoice_amount : existing.invoice_amount;

    let updatedAssignedBdoId = existing.assigned_bdo_id;
    let updatedAssignedCroId = existing.assigned_cro_id;
    let updatedStatus = existing.status;
    let autoAssignNote = '';

    // If existing WO has no assigned BDO, and sender is a BDO, auto-assign only if already marked RFO
    if (!existing.assigned_bdo_id && userMatch) {
      if (userMatch.user.role !== 'CRO') {
        const isPreservation = !existing.department || existing.department === 'PRESERVATION';
        const isMarkedRfo = Boolean(existing.rfo_date && existing.status !== 'Pending RFO');
        if (!isPreservation || isMarkedRfo) {
          updatedAssignedBdoId = userMatch.user.id;
          if (existing.status === 'Need to Assign') {
            updatedStatus = 'Not in Action';
          }
          autoAssignNote = ` Auto-assigned BDO to ${userMatch.user.name} (${userMatch.user.email}). Status: ${updatedStatus}.`;
        }
      } else if (!existing.assigned_cro_id) {
        updatedAssignedCroId = userMatch.user.id;
        autoAssignNote = ` Auto-assigned CRO to ${userMatch.user.name} (${userMatch.user.email}).`;
      }
    }

    // Auto-assign all CROs in LLC's team if LLC is set or updated
    if (updatedLlcId) {
      const croRows = db.prepare('SELECT cro_id FROM llc_cro_assignments WHERE llc_id = ?').all(updatedLlcId) as { cro_id: number }[];
      if (croRows.length > 0) {
        const insertWoCro = db.prepare('INSERT OR IGNORE INTO wo_cro_assignments (wo_id, cro_id) VALUES (?, ?)');
        for (const r of croRows) {
          insertWoCro.run(existing.id, r.cro_id);
        }
        if (!updatedAssignedCroId) {
          updatedAssignedCroId = croRows[0].cro_id;
        }
        const croUsers = db.prepare(`SELECT name FROM users WHERE id IN (${croRows.map(() => '?').join(',')})`).all(...croRows.map(r => r.cro_id)) as { name: string }[];
        autoAssignNote += ` Assigned to LLC CRO Team: ${croUsers.map(u => u.name).join(', ')}.`;
      }
    }

    const nowUs = getUtcMinus5DateTimeStr();
    const updatedState = extractStateFromAddress(updatedAddress);
    db.prepare(`
      UPDATE work_orders 
      SET address = ?, state = ?, client_id = ?, llc_id = ?, ppw = ?, ppw_date = ?, due_date = ?,
          initial_due_date = coalesce(initial_due_date, ?), priority = ?,
          assigned_bdo_id = ?, assigned_cro_id = ?, status = ?, work_type = ?, invoice_amount = ?,
          parent_wo_id = ?, child_scope = ?, updated_at = ?
      WHERE id = ?
    `).run(
      updatedAddress, updatedState, updatedClientId, updatedLlcId, updatedPpw, updatedPpwDate, updatedDueDate,
      updatedDueDate, updatedPriority,
      updatedAssignedBdoId, updatedAssignedCroId, updatedStatus, updatedWorkType, updatedInvoiceAmount,
      updatedParentWoId, updatedChildScope, nowUs, existing.id
    );

    // If newly linked as child work order, log history on parent work order
    if (parentWoId && parentWoId !== existing.parent_wo_id) {
      const parentRow = db.prepare('SELECT id, wo_number FROM work_orders WHERE id = ?').get(parentWoId) as { id: number; wo_number: string } | undefined;
      if (parentRow) {
        db.prepare(`
          INSERT INTO wo_history (wo_id, user_id, action, details)
          VALUES (?, ?, 'Child Work Order Linked', ?)
        `).run(parentRow.id, updatedAssignedBdoId || updatedAssignedCroId || null, `Child Work Order #${wo_number} linked via MS Teams update. Scope: "${updatedChildScope}".`);
      }
    }

    // Update any prior rejected messages for this WO or parent WO to 'recovered'
    try {
      const baseWo = childMatch ? childMatch[1].trim() : wo_number;
      db.prepare("UPDATE teams_messages SET action_taken = 'recovered' WHERE (parsed_wo_number = ? OR parsed_wo_number = ?) AND action_taken = 'rejected'").run(wo_number, baseWo);
    } catch (e) {
      console.warn('[Teams Import] Error updating previous rejected message status on update:', e);
    }

    const changeSummary = diffs.join(', ');
    db.prepare(`
      INSERT INTO wo_history (wo_id, user_id, action, details)
      VALUES (?, ?, 'Updated via MS Teams Message', ?)
    `).run(existing.id, updatedAssignedBdoId || null, `Updated details from ${sender}: ${changeSummary}.${autoAssignNote}`);

    db.prepare(`
      INSERT INTO wo_comments (wo_id, user_id, comment, type)
      VALUES (?, 1, ?, 'general')
    `).run(existing.id, `[MS Teams Chat Update from ${formattedSender}]:\n${changeSummary}\n\n${parsed.cleanText}`);

    db.prepare(`
      INSERT INTO teams_messages (sender, raw_message, parsed_wo_number, action_taken)
      VALUES (?, ?, ?, 'updated')
    `).run(formattedSender, parsed.cleanText, wo_number);

    return {
      success: true,
      action: 'updated' as const,
      wo_number,
      wo_id: existing.id,
      assignedUser: userMatch ? userMatch.user : null,
      assigned_user: userMatch ? userMatch.user : null,
      changes: diffs,
      message: `Work Order ${wo_number} was updated from Teams message (${changeSummary}).${autoAssignNote}`,
    };
  } else {
    // CREATE NEW WORK ORDER
    // Standard US Time (UTC-5)
    const nowUs = getUtcMinus5DateTimeStr();
    // rfo_date is NULL upon receipt; CRO will mark as RFO later
    const rfo_date = null;
    const initial_due_date = parsed.due_date || null;
    const due_date = parsed.due_date || null;

    let assignedBdoId: number | null = null;
    let assignedCroId: number | null = null;
    let initialStatus = 'Pending RFO';

    if (userMatch) {
      const u = userMatch.user;
      if (u.role === 'CRO') {
        assignedCroId = u.id;
      }
      // For Preservation, a work order cannot be assigned to a BDO unless it is marked RFO.
      // Newly created orders start in 'Pending RFO' awaiting CRO review.
      assignedBdoId = null;
      initialStatus = 'Pending RFO';
    }

    // Auto-assign ALL CROs from LLC's assigned CRO team
    let teamCroIds: number[] = [];
    if (llcId) {
      const croRows = db.prepare('SELECT cro_id FROM llc_cro_assignments WHERE llc_id = ?').all(llcId) as { cro_id: number }[];
      teamCroIds = croRows.map(r => r.cro_id);
    }

    if (userMatch && userMatch.user.role === 'CRO') {
      if (!teamCroIds.includes(userMatch.user.id)) {
        teamCroIds.push(userMatch.user.id);
      }
    }

    if (teamCroIds.length > 0 && !assignedCroId) {
      assignedCroId = teamCroIds[0];
    }

    const work_type = parsed.work_type || 'Bid Request';
    const invoice_amount = (parsed.invoice_amount !== null && parsed.invoice_amount !== undefined) ? parsed.invoice_amount : null;
    const state = extractStateFromAddress(address);

    const result = db.prepare(`
      INSERT INTO work_orders (
        wo_number, address, state, client_id, llc_id, ppw, ppw_date,
        work_type, invoice_amount, in_field_submitted,
        created_date, rfo_date, due_date, initial_due_date, priority, status,
        assigned_bdo_id, assigned_cro_id, parent_wo_id, child_scope, material_cost,
        created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
    `).run(
      wo_number,
      address,
      state,
      clientId,
      llcId,
      (parsed.ppw && parsed.ppw !== 'Created') ? parsed.ppw : null,
      parsed.ppw_date || null,
      work_type,
      invoice_amount,
      nowUs,
      due_date,
      initial_due_date,
      priority,
      initialStatus,
      assignedBdoId,
      assignedCroId,
      parentWoId,
      childScope,
      nowUs,
      nowUs
    );

    const newId = Number(result.lastInsertRowid);
    markSpamImportedByWoNumber(db, wo_number, newId, null);

    // If child work order, log history on parent work order
    if (parentWoId) {
      const parentRow = db.prepare('SELECT id, wo_number FROM work_orders WHERE id = ?').get(parentWoId) as { id: number; wo_number: string } | undefined;
      if (parentRow) {
        db.prepare(`
          INSERT INTO wo_history (wo_id, user_id, action, details)
          VALUES (?, ?, 'Child Work Order Created', ?)
        `).run(parentRow.id, assignedBdoId || assignedCroId || null, `Child work order #${wo_number} received from Teams group chat for scope "${childScope}".`);
      }
    }

    // Record all team CROs in wo_cro_assignments
    if (teamCroIds.length > 0) {
      const insertWoCro = db.prepare('INSERT OR IGNORE INTO wo_cro_assignments (wo_id, cro_id) VALUES (?, ?)');
      for (const cId of teamCroIds) {
        insertWoCro.run(newId, cId);
      }
    }

    let historyDetails = options?.isWatcherRetry
      ? `Created via Automatic Teams Watcher: Recovered missed Teams chat message from ${sender} after required Client/LLC was added.`
      : `Received from ${sender} in Teams group chat.`;
    historyDetails += ` Work Type: ${work_type}${invoice_amount != null ? `, Approval Amount: $${Number(invoice_amount).toFixed(2)}` : ''}.`;
    if (userMatch) {
      historyDetails += ` Automatically assigned to ${userMatch.user.name} (${userMatch.user.email}) [Role: ${userMatch.user.role}]. Status: ${initialStatus}.`;
    }
    if (teamCroIds.length > 0) {
      const croUsers = db.prepare(`SELECT name FROM users WHERE id IN (${teamCroIds.map(() => '?').join(',')})`).all(...teamCroIds) as { name: string }[];
      const croNames = croUsers.map(u => u.name).join(', ');
      historyDetails += ` Automatically assigned to LLC CRO Team: ${croNames} (${teamCroIds.length} CRO${teamCroIds.length > 1 ? 's' : ''}).`;
    } else if (!userMatch) {
      historyDetails += ` Awaiting CRO review to mark RFO.`;
    }

    const historyAction = options?.isWatcherRetry ? 'Created via Automatic Teams Watcher' : 'Created via MS Teams group chat';

    db.prepare(`
      INSERT INTO wo_history (wo_id, user_id, action, new_status, details)
      VALUES (?, ?, ?, ?, ?)
    `).run(newId, assignedBdoId || assignedCroId || null, historyAction, initialStatus, historyDetails);

    db.prepare(`
      INSERT INTO wo_comments (wo_id, user_id, comment, type)
      VALUES (?, ?, ?, 'general')
    `).run(
      newId,
      assignedBdoId || assignedCroId || 1,
      options?.isWatcherRetry
        ? `[Automatic Teams Watcher Recovery]:\nWork order created after client/LLC was registered in the system. Original message from ${formattedSender}:\n${parsed.cleanText}`
        : `[MS Teams Ingestion from ${formattedSender}]:\n${parsed.cleanText}`
    );

    db.prepare(`
      INSERT INTO teams_messages (sender, raw_message, parsed_wo_number, action_taken)
      VALUES (?, ?, ?, 'created')
    `).run(formattedSender, parsed.cleanText, wo_number);

    // Always update older rejected messages for this WO or parent WO to 'recovered'
    try {
      const baseWo = childMatch ? childMatch[1].trim() : wo_number;
      db.prepare("UPDATE teams_messages SET action_taken = 'recovered' WHERE (parsed_wo_number = ? OR parsed_wo_number = ?) AND action_taken = 'rejected'").run(wo_number, baseWo);
    } catch (e) {
      console.warn('[Teams Import] Error updating previous rejected message status:', e);
    }

    // If recovered by watcher, notify Teams chat
    if (options?.isWatcherRetry) {
      const targetChatId = chatId || getSetting('teams_chat_id', '') || process.env.TEAMS_GROUP_CHAT_ID || '';
      const clientLabel = matchedClient ? matchedClient.name : 'Registered Client';
      const recoveryNotice = `✅ [WinGrow Watcher] Work Order ${wo_number} has now been created in WinGrow for Client "${clientLabel}"! (Recovered from earlier Teams message by ${sender})`;
      sendTeamsChatMessage(targetChatId, recoveryNotice).catch(err => console.warn('[Watcher] Notification send warning:', err));
    }

    return {
      success: true,
      action: 'created' as const,
      wo_number,
      wo_id: newId,
      status: initialStatus,
      assignedUser: userMatch ? userMatch.user : null,
      assigned_user: userMatch ? userMatch.user : null,
      message: userMatch
        ? `New Work Order ${wo_number} created and automatically assigned to ${userMatch.user.name} (${userMatch.user.email}) with status '${initialStatus}'. Later HOD can re-assign if desired.`
        : `New Work Order ${wo_number} created with status 'Pending RFO' (awaiting CRO RFO confirmation).`,
    };
  }
}

export async function ingestTeamsMessage(
  sender: string,
  rawMessage: string,
  senderEmail?: string,
  explicitFields?: {
    wo_number?: string;
    address?: string;
    clientName?: string;
    llcName?: string;
    ppw?: string;
    ppw_date?: string;
    due_date?: string;
    priority?: 'Low' | 'Medium' | 'High' | 'Urgent';
    work_type?: string;
    invoice_amount?: number | null;
  },
  chatId?: string,
  options?: {
    skipErrorNotification?: boolean;
    isWatcherRetry?: boolean;
  }
) {
  // Ignore messages from the bot itself
  const sLower = sender.toLowerCase();
  if (sLower.includes('wingrow') || sLower.includes('winops') || sLower.includes('winbdo') || sLower.includes('bot') || sLower.includes('automation') || sLower.includes('workflow') || sLower.includes('power automate')) {
    return {
      success: true,
      action: 'skipped' as const,
      message: 'Skipped bot/workflow message.',
    };
  }

  // Split into individual WO blocks if message contains multiple work orders
  const blocks = splitTeamsMessageIntoWOBlocks(rawMessage);

  if (blocks.length > 1) {
    const results: any[] = [];
    for (const b of blocks) {
      const res = await ingestSingleWO(sender, b, senderEmail, explicitFields, chatId, options);
      results.push(res);
    }
    const createdCount = results.filter(r => r.action === 'created').length;
    const updatedCount = results.filter(r => r.action === 'updated').length;
    const ignoredCount = results.filter(r => r.action === 'ignored').length;
    const errorCount = results.filter(r => r.action === 'error').length;

    return {
      success: errorCount === 0 || createdCount > 0 || updatedCount > 0,
      action: 'multiple' as const,
      results,
      count: blocks.length,
      createdCount,
      updatedCount,
      ignoredCount,
      errorCount,
      message: `Processed ${blocks.length} work orders in message: ${createdCount} created, ${updatedCount} updated, ${ignoredCount} identical/ignored, ${errorCount} errors.`,
    };
  }

  return await ingestSingleWO(sender, blocks[0] || rawMessage, senderEmail, explicitFields, chatId, options);
}

export const TARGET_WO_IMPORT_CHAT_ID = '19:3299d98c220e49819312049b712f24f0@thread.v2';

export function getActiveTeamsChatId(): string {
  const current = getSetting('teams_chat_id', '') || process.env.TEAMS_GROUP_CHAT_ID || '';
  if (!current || current === '19:8dc1fe2c65b848ed9cde4502bd8ff565@thread.v2') {
    return TARGET_WO_IMPORT_CHAT_ID;
  }
  return current;
}

export function extractThreadId(input: string): string {
  // If user pasted a full URL from Teams, extract the thread ID
  // Example: https://teams.microsoft.com/l/message/19%3Axxx%40thread.v2/...
  let cleaned = decodeURIComponent(input.trim());
  const match = cleaned.match(/(19:[a-zA-Z0-9_\-\.]+@thread\.[a-zA-Z0-9_\-]+)/);
  if (match) return match[1];
  return cleaned;
}

export async function fetchTeamsChatMessages(chatId?: string, maxPages = 3) {
  const token = await getAzureGraphToken();
  const rawId = chatId || getActiveTeamsChatId();
  const cleanId = (rawId === '19:8dc1fe2c65b848ed9cde4502bd8ff565@thread.v2') ? TARGET_WO_IMPORT_CHAT_ID : extractThreadId(rawId);

  let url: string | null = `https://graph.microsoft.com/v1.0/chats/${encodeURIComponent(cleanId)}/messages?$top=50`;
  const allMessages: any[] = [];
  let pageCount = 0;

  while (url && pageCount < maxPages) {
    const response: Response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (!response.ok) {
      if (allMessages.length > 0) break;
      const errorText = await response.text();
      throw new Error(`Graph API error (${response.status}): ${errorText}`);
    }

    const data: any = await response.json();
    const batch = data.value || [];
    allMessages.push(...batch);
    pageCount++;
    url = data['@odata.nextLink'] || null;
  }

  return allMessages;
}

export async function fetchTeamsChannelMessages(teamId: string, channelId: string) {
  const token = await getAzureGraphToken();
  const cleanTeamId = teamId.trim();
  const cleanChannelId = extractThreadId(channelId);

  const url = `https://graph.microsoft.com/v1.0/teams/${cleanTeamId}/channels/${encodeURIComponent(cleanChannelId)}/messages?$top=20`;
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Graph API error (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  return data.value || [];
}

export async function testAzureConnection() {
  try {
    const token = await getAzureGraphToken();
    const payloadPart = token.split('.')[1];
    const decoded = JSON.parse(Buffer.from(payloadPart, 'base64').toString('utf-8'));
    const roles: string[] = decoded.roles || [];
    const canSendViaGraph = roles.includes('ChatMessage.Send.All') || roles.includes('ChatMessage.Send.Chat') || roles.includes('Teamwork.Migrate.All');
    const webhookUrl = getSetting('teams_webhook_url', '') || process.env.TEAMS_WEBHOOK_URL || '';

    return {
      connected: true,
      tenantId: process.env.AZURE_TENANT_ID || '2fd6ec37-10d6-4161-bd34-975632a7e8f5',
      clientId: process.env.AZURE_CLIENT_ID || 'e4126c49-36a7-4db3-afd7-9c99a035ba1f',
      appName: decoded.app_displayname || 'RnD WO Import Automation',
      roles,
      canSendViaGraph,
      hasWebhook: !!webhookUrl,
      webhookConfigured: !!webhookUrl,
      webhookPreview: webhookUrl ? (webhookUrl.substring(0, 32) + '...') : '',
      outgoingReady: canSendViaGraph || !!webhookUrl,
      expiresAt: new Date(decoded.exp * 1000).toISOString(),
    };
  } catch (error: any) {
    return {
      connected: false,
      error: error.message,
    };
  }
}
