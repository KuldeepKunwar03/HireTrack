import Papa from 'papaparse';

/**
 * Turns a messy recruiting spreadsheet into clean candidate rows, on purpose:
 * every change is recorded as an issue so the user can see exactly what was fixed and why.
 *
 * Pure functions only (no database), so every rule is unit-tested in isolation.
 *
 * Issue severities:
 *   fixed    a confident, mechanical fix (trimmed, re-cased, unit converted)
 *   warning  we had to make an assumption, or dropped a value we couldn't read; worth a look
 *   error    the row can't be imported as it is (no name, no matching job, not your job)
 */

// ---------------------------------------------------------------- headers

export const FIELD_ALIASES = {
  name: ['name', 'full name', 'candidate', 'candidate name', 'applicant', 'applicant name'],
  email: ['email', 'e mail', 'email id', 'email address', 'mail', 'mail id'],
  phone: ['phone', 'phone no', 'phone number', 'mobile', 'mobile no', 'mobile number', 'contact', 'contact no', 'contact number'],
  job: ['job', 'role', 'position', 'applied for', 'job title', 'applied role', 'opening'],
  stage: ['stage', 'status', 'pipeline stage', 'current status', 'current stage'],
  noticePeriod: ['notice', 'notice period', 'np', 'notice days', 'notice period days'],
  availableFrom: ['available from', 'availability', 'joining date', 'can join', 'can join from', 'date of joining', 'doj'],
  experience: ['experience', 'exp', 'yoe', 'years of experience', 'total exp', 'total experience', 'experience years'],
  expectedSalary: ['expected salary', 'expected ctc', 'ectc', 'salary expectation', 'expected ctc lpa'],
  currentCompany: ['current company', 'company', 'employer', 'current employer', 'current org', 'organisation', 'organization'],
  location: ['location', 'city', 'current location', 'current city'],
  skills: ['skills', 'key skills', 'tech stack', 'skill set', 'skillset'],
  source: ['source', 'channel', 'sourced from', 'lead source'],
  note: ['notes', 'note', 'comments', 'comment', 'remarks', 'feedback'],
};

const words = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const ALIAS_LOOKUP = new Map(
  Object.entries(FIELD_ALIASES).flatMap(([field, aliases]) => aliases.map((a) => [a, field])),
);

/** Maps each spreadsheet header to one of our fields ("E-mail " → email). Unknown headers are reported, not guessed. */
export function mapHeaders(headers) {
  const mapping = {};
  const unmapped = [];
  const taken = new Set();
  for (const header of headers) {
    const field = ALIAS_LOOKUP.get(words(header));
    if (field && !taken.has(field)) {
      mapping[header] = field;
      taken.add(field);
    } else if (words(header)) {
      unmapped.push(header);
    }
  }
  return { mapping, unmapped };
}

// ---------------------------------------------------------------- helpers

const collapse = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const fixed = (message) => ({ severity: 'fixed', message });
const warning = (message) => ({ severity: 'warning', message });
const error = (message) => ({ severity: 'error', message });
const EMPTY_MARKERS = new Set(['', '-', '--', 'na', 'n a', 'none', 'nil', 'null', 'tbd', 'unknown', '?']);
const isEmptyMarker = (s) => EMPTY_MARKERS.has(words(s)) && !/\d/.test(String(s));

/**
 * Title-case only text that is ALL CAPS or all lowercase, so "McDonald" or "DeSouza" survive.
 * With keepUpper (company names), ALL CAPS is left alone too: "TCS" and "EY" are acronyms.
 */
export function fixCase(text, { keepUpper = false } = {}) {
  const s = collapse(text);
  const letters = s.replace(/[^\p{L}]/gu, '');
  const isUpper = letters === letters.toUpperCase();
  const isLower = letters === letters.toLowerCase();
  if (!letters || (!isUpper && !isLower) || (keepUpper && isUpper)) return s;
  return s.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (m, sep, ch) => sep + ch.toUpperCase());
}

// ---------------------------------------------------------------- field cleaners
// Each returns { value, issue? }.

export function cleanName(raw) {
  let s = collapse(raw).replace(/[^\p{L}\p{M}\s.,'-]/gu, '').trim();
  if (!s) return { value: '', issue: error('Name is missing') };

  const issues = [];
  // "Sharma, Kavya" → "Kavya Sharma"
  const parts = s.split(',').map((p) => p.trim());
  if (parts.length === 2 && parts[0] && parts[1]) {
    s = `${parts[1]} ${parts[0]}`;
    issues.push('reordered "Last, First"');
  }
  const cased = fixCase(s);
  if (cased !== s) issues.push('fixed capitalisation');
  s = cased;

  if (s === raw) return { value: s };
  return { value: s, issue: fixed(issues.length ? cap(issues.join(', ')) : 'Tidied spacing') };
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

export function cleanEmail(raw) {
  const original = String(raw ?? '');
  if (isEmptyMarker(original)) return { value: '' };

  const s = original
    .trim()
    .toLowerCase()
    .replace(/^mailto:/, '')
    .replace(/ +at +/g, '@')
    .replaceAll('[at]', '@')
    .replaceAll('(at)', '@')
    .replaceAll('[dot]', '.')
    .replaceAll('(dot)', '.')
    .replace(/\s+/g, '')
    .replace(/[.,;]+$/, '');

  if (!EMAIL_RE.test(s)) {
    return { value: '', issue: warning(`"${collapse(original)}" is not a valid email, so it was left blank`) };
  }
  if (s === original) return { value: s };
  return { value: s, issue: fixed('Normalised email (lower-case, no spaces or "mailto:"/"[at]")') };
}

export function cleanPhone(raw) {
  const s = collapse(raw);
  if (isEmptyMarker(s)) return { value: '' };
  if (/\d\.?\d*e\+\d+/i.test(s)) {
    return { value: '', issue: warning(`"${s}" was mangled by a spreadsheet (scientific notation); left blank`) };
  }

  let digits = s.replace(/\D/g, '');
  const international = s.startsWith('+') || s.startsWith('00');
  if (s.startsWith('00')) digits = digits.slice(2);

  let value = null;
  if (!international && digits.length === 10) value = `+91${digits}`;
  else if (!international && digits.length === 11 && digits.startsWith('0')) value = `+91${digits.slice(1)}`;
  else if (digits.length === 12 && digits.startsWith('91')) value = `+${digits}`;
  else if (international && digits.length >= 8 && digits.length <= 15) value = `+${digits}`;

  if (!value) return { value: '', issue: warning(`"${s}" doesn't look like a phone number; left blank`) };
  if (value === s) return { value };
  const assumedIndia = !international && !(digits.length === 12 && digits.startsWith('91'));
  return {
    value,
    issue: fixed(assumedIndia ? 'Normalised to +91 format (10-digit Indian number)' : 'Normalised to international format'),
  };
}

const UNIT_DAYS = { day: 1, week: 7, month: 30 };
function unitOf(token) {
  if (!token) return null;
  if (/^d/.test(token)) return 'day';
  if (/^w/.test(token)) return 'week';
  if (/^m/.test(token)) return 'month';
  return null;
}

/** "Immediate" → 0, "30 days" → 30, "2 months" → 60, "6 wks" → 42, "15d" → 15, "30-45 days" → 45. */
export function parseNoticePeriod(raw) {
  const s = collapse(raw).toLowerCase();
  if (isEmptyMarker(s)) return { value: null, issue: warning('Notice period missing, so availability is unknown') };
  if (/\b(immediate(ly)?|imm|asap|available now|now)\b/.test(s) || /^0+$/.test(s)) {
    return { value: 0, issue: s === '0' ? undefined : fixed('Read as 0 days') };
  }

  const m = s.match(
    /(\d+(?:\.\d+)?)(?:\s*(?:-|to)\s*(\d+(?:\.\d+)?))?\s*(days?|d|weeks?|wks?|w|months?|mons?|mos?|m)?\b/,
  );
  if (!m) return { value: null, issue: warning(`Couldn't read notice period "${collapse(raw)}"`) };

  const n = Number(m[2] ?? m[1]);
  let unit = unitOf(m[3]);
  const notes = [];
  if (m[2]) notes.push(`range ${m[1]}-${m[2]} given, used the upper bound`);
  let severity = m[2] ? 'warning' : 'fixed';
  if (!unit) {
    // A bare small number almost always means months ("3"), a bigger one days ("45").
    unit = n <= 6 ? 'month' : 'day';
    notes.push(`no unit, assumed ${unit}s`);
    if (unit === 'month') severity = 'warning';
  }
  const value = Math.round(n * UNIT_DAYS[unit]);
  if (value > 365) return { value: null, issue: warning(`Notice period "${collapse(raw)}" is implausibly long; left blank`) };

  const message = cap(`read as ${value} days${notes.length ? ` (${notes.join('; ')})` : ''}`);
  if (String(value) === s) return { value };
  return { value, issue: { severity, message } };
}

/** "3 yrs" → 3, "2y 6m" → 2.5, "18 months" → 1.5, "5+" → 5, "fresher" → 0. */
export function parseExperience(raw) {
  const s = collapse(raw).toLowerCase();
  if (isEmptyMarker(s)) return { value: null };
  if (/\b(fresher|fresh graduate|entry level|no experience)\b/.test(s)) return { value: 0, issue: fixed('Read as 0 years') };

  const years = s.match(/(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?|y)\b/);
  const months = s.match(/(\d+)\s*(?:months?|mos?|m)\b/);
  const range = s.match(/^(\d+(?:\.\d+)?)\s*(?:-|to)\s*(\d+(?:\.\d+)?)/);
  const plain = s.match(/^(\d+(?:\.\d+)?)\s*\+?$/);

  let value;
  let issue;
  if (range) {
    value = Number(range[1]);
    issue = warning(`Range given, used the lower bound (${value} years)`);
  } else if (years || months) {
    value = (years ? Number(years[1]) : 0) + (months ? Number(months[1]) / 12 : 0);
  } else if (plain) {
    value = Number(plain[1]);
  } else {
    return { value: null, issue: warning(`Couldn't read experience "${collapse(raw)}"`) };
  }

  value = Math.round(value * 10) / 10;
  if (value > 60) return { value: null, issue: warning(`Experience "${collapse(raw)}" is implausible; left blank`) };
  if (!issue && String(value) !== s) issue = fixed(`Read as ${value} years`);
  return { value, issue };
}

/** Normalises salaries to INR per year: "12 LPA", "₹12,00,000", "18L", "1.2 cr", "85k/month". */
export function parseSalary(raw) {
  const original = collapse(raw);
  const s = original.toLowerCase().replace(/,/g, '');
  if (isEmptyMarker(s)) return { value: null };
  if (/[$€£]|\b(usd|eur|gbp)\b/.test(s)) {
    return { value: null, issue: warning(`"${original}" is not in INR; left blank rather than guess an exchange rate`) };
  }

  const m = s.match(/(\d+(?:\.\d+)?)/);
  if (!m) return { value: null, issue: warning(`Couldn't read salary "${original}"`) };
  let value = Number(m[1]);
  const notes = [];
  let severity = 'fixed';

  if (/\b(lpa|lakhs?|lacs?|lac)\b|\d\s*l\b|\bl\b/.test(s)) value *= 1e5;
  else if (/\b(cr|crores?)\b|\d\s*cr\b/.test(s)) value *= 1e7;
  else if (/\d\s*k\b/.test(s)) value *= 1e3;

  if (/(per\s*month|\/\s*month|\/\s*m\b|\bpm\b|\bmonthly\b|p\.m)/.test(s)) {
    value *= 12;
    notes.push('monthly figure × 12');
  }
  if (value < 200) {
    // "12" in an "Expected CTC" column means 12 lakhs per annum.
    value *= 1e5;
    notes.push('no unit, assumed lakhs per annum');
    severity = 'warning';
  }

  value = Math.round(value);
  if (String(value) === original) return { value };
  const lakhs = Math.round((value / 1e5) * 100) / 100;
  return { value, issue: { severity, message: `Read as ₹${lakhs} lakh per year${notes.length ? ` (${notes.join('; ')})` : ''}` } };
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const monthIndex = (name) => MONTHS.indexOf(String(name).slice(0, 3).toLowerCase());
const fullYear = (y) => (String(y).length === 2 ? 2000 + Number(y) : Number(y));

function makeDate(y, m, d) {
  const date = new Date(y, m - 1, d);
  // new Date(2027, 1, 31) silently rolls over to March, so check it round-trips.
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return date;
}

const iso = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/**
 * Reads the date formats people actually type. Ambiguous day/month (03/04/2027) is read as
 * DD/MM (Indian convention) and flagged. Returns an ISO date string (YYYY-MM-DD) or null.
 */
export function parseDate(raw) {
  const s = collapse(raw);
  if (isEmptyMarker(s)) return { value: null };
  let m;
  let date = null;
  let issue;

  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) {
    date = makeDate(+m[1], +m[2], +m[3]);
  } else if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/))) {
    const [a, b, y] = [+m[1], +m[2], fullYear(m[3])];
    if (a > 12) date = makeDate(y, b, a);
    else if (b > 12) {
      date = makeDate(y, a, b);
      issue = warning('Read as month/day/year (US format)');
    } else {
      date = makeDate(y, b, a);
      if (a !== b) issue = warning('Ambiguous day/month; read as DD/MM/YYYY');
    }
  } else if ((m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]{3,9})[\s,-]+(\d{2}|\d{4})$/i)) && monthIndex(m[2]) >= 0) {
    date = makeDate(fullYear(m[3]), monthIndex(m[2]) + 1, +m[1]);
  } else if ((m = s.match(/^([a-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i)) && monthIndex(m[1]) >= 0) {
    date = makeDate(+m[3], monthIndex(m[1]) + 1, +m[2]);
  } else if (/^\d{5}$/.test(s) && +s > 30000 && +s < 70000) {
    // Excel stores dates as days since 1899-12-30 and sometimes exports the raw number.
    const excel = new Date(1899, 11, 30);
    excel.setDate(excel.getDate() + Number(s));
    date = excel;
    issue = fixed('Converted an Excel date serial number');
  }

  if (!date) return { value: null, issue: warning(`"${s}" is not a valid date; left blank`) };
  const value = iso(date);
  if (!issue && value !== s) issue = fixed(`Read as ${value}`);
  return { value, issue };
}

// Checked in this order so "offer declined" is rejected and "offer accepted" is hired.
const STAGE_SYNONYMS = [
  ['rejected', ['rejected', 'rej', 'reject', 'declined', 'not selected', 'no hire', 'dropped', 'withdrawn', 'not interested']],
  ['hired', ['hired', 'joined', 'accepted', 'onboarded']],
  ['offer', ['offer', 'offered', 'offer sent', 'offer extended', 'offer made']],
  ['interview', ['interview', 'interviewing', 'tech interview', 'technical interview', 'technical round', 'round 1', 'round 2', 'round 3', 'r1', 'r2', 'r3', 'onsite', 'final round']],
  ['screening', ['screening', 'screen', 'phone screen', 'phone screening', 'hr screen', 'hr round', 'shortlisted', 'shortlist']],
  ['applied', ['applied', 'new', 'sourced', 'application received', 'received']],
];

export function normalizeStage(raw) {
  const key = words(raw);
  if (!key) return { value: 'applied', issue: warning('No stage given; set to Applied') };

  for (const [stage, synonyms] of STAGE_SYNONYMS) {
    if (synonyms.includes(key)) {
      return key === stage && raw === stage ? { value: stage } : { value: stage, issue: fixed(`"${collapse(raw)}" → ${stage}`) };
    }
  }
  for (const [stage, synonyms] of STAGE_SYNONYMS) {
    if (synonyms.some((syn) => new RegExp(`\\b${syn}\\b`).test(key))) {
      return { value: stage, issue: fixed(`"${collapse(raw)}" → ${stage}`) };
    }
  }
  return { value: 'applied', issue: warning(`Unknown stage "${collapse(raw)}"; set to Applied`) };
}

export function cleanSkills(raw) {
  const original = String(raw ?? '');
  const seen = new Set();
  const value = [];
  for (const part of original.split(/[,;|]|\s\/\s/)) {
    const skill = collapse(part);
    if (skill && !seen.has(skill.toLowerCase())) {
      seen.add(skill.toLowerCase());
      value.push(skill);
    }
  }
  const dropped = original.split(/[,;|]|\s\/\s/).filter((p) => collapse(p)).length - value.length;
  return { value, issue: dropped > 0 ? fixed(`Removed ${dropped} duplicate skill${dropped > 1 ? 's' : ''}`) : undefined };
}

const TITLE_EXPANSIONS = [
  [/\bsr\b/g, 'senior'],
  [/\bjr\b/g, 'junior'],
  [/\b(engg|eng)\b/g, 'engineer'],
  [/\bfe\b/g, 'frontend'],
  [/\bbe\b/g, 'backend'],
  [/\bfront end\b/g, 'frontend'],
  [/\bback end\b/g, 'backend'],
];

export function normalizeTitle(title) {
  let s = words(title);
  for (const [re, replacement] of TITLE_EXPANSIONS) s = s.replace(re, replacement);
  return s;
}

/** Matches a free-text job title to an existing job. Never invents a job. */
export function matchJob(raw, jobs) {
  const original = collapse(raw);
  if (!original) return { value: null, issue: error('No job given') };
  const wanted = normalizeTitle(original);

  const exact = jobs.find((j) => normalizeTitle(j.title) === wanted);
  if (exact) {
    return exact.title === original ? { value: exact } : { value: exact, issue: fixed(`Matched "${original}" to ${exact.title}`) };
  }
  // "Sr. Data Analyst" → Data Analyst, but only when exactly one job fits.
  const partial = jobs.filter((j) => {
    const title = normalizeTitle(j.title);
    return new RegExp(`\\b${title}\\b`).test(wanted) || new RegExp(`\\b${wanted}\\b`).test(title);
  });
  if (partial.length === 1) {
    return { value: partial[0], issue: warning(`No exact match for "${original}"; matched to ${partial[0].title}`) };
  }
  return { value: null, issue: error(`No job called "${original}". Pick a job for this row or create the job first`) };
}

// ---------------------------------------------------------------- rows

const CLEANERS = {
  name: cleanName,
  email: cleanEmail,
  phone: cleanPhone,
  stage: normalizeStage,
  noticePeriodDays: parseNoticePeriod,
  availableFrom: parseDate,
  experienceYears: parseExperience,
  expectedSalary: parseSalary,
  skills: cleanSkills,
};

// spreadsheet field name → candidate field name
const TARGET = { noticePeriod: 'noticePeriodDays', experience: 'experienceYears' };

function isBlankRow(raw) {
  return Object.values(raw).every((v) => !collapse(v));
}

// Cells are user-supplied: cap their length so no single cell can make the parsers slow.
const MAX_CELL = { note: 2000 };
const clip = (value, field) => String(value ?? '').slice(0, MAX_CELL[field] ?? 200);

function cleanRow(raw, rowNumber, mapping, { jobs }) {
  const source = {};
  for (const [header, field] of Object.entries(mapping)) source[field] = clip(raw[header], field);

  const data = {};
  const issues = [];
  const record = (field, original, result) => {
    data[field] = result.value;
    if (result.issue) issues.push({ field, original: collapse(original), ...result.issue });
  };

  record('name', source.name, cleanName(source.name ?? ''));
  for (const field of ['email', 'phone', 'stage', 'noticePeriod', 'availableFrom', 'experience', 'expectedSalary', 'skills']) {
    const target = TARGET[field] ?? field;
    if (field in source) record(target, source[field], CLEANERS[target](source[field]));
  }
  if (!('stage' in source)) data.stage = 'applied'; // no stage column at all: everyone is a new applicant
  for (const field of ['currentCompany', 'location']) {
    if (source[field] !== undefined) {
      const value = fixCase(source[field], { keepUpper: field === 'currentCompany' });
      data[field] = value;
      if (collapse(source[field]) !== value) issues.push({ field, original: collapse(source[field]), ...fixed('Fixed capitalisation') });
    }
  }
  for (const field of ['source', 'note']) {
    if (source[field] !== undefined) data[field] = collapse(source[field]);
  }

  data.jobTitle = collapse(source.job);
  const job = matchJob(source.job, jobs);
  data.job = job.value ? String(job.value._id) : null;
  if (job.issue) issues.push({ field: 'job', original: data.jobTitle, ...job.issue });

  return { rowNumber, status: 'ready', data, issues };
}

const filledFields = (data) =>
  Object.values(data).filter((v) => (Array.isArray(v) ? v.length : v !== null && v !== '' && v !== undefined)).length;

const isEmptyValue = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);

/** Rows that share an email or a phone number are the same person: merge them into one. */
function mergeDuplicates(rows) {
  const groups = [];
  const groupByKey = new Map();
  for (const row of rows) {
    if (row.status === 'empty') continue;
    const keys = [row.data.email && `email:${row.data.email}`, row.data.phone && `phone:${row.data.phone}`].filter(Boolean);
    let group = keys.map((k) => groupByKey.get(k)).find(Boolean);
    if (!group) groups.push((group = []));
    group.push(row);
    for (const key of keys) if (!groupByKey.has(key)) groupByKey.set(key, group);
  }

  for (const group of groups) {
    if (group.length < 2) continue;
    // Keep the most complete row and fill its gaps from the others. Job choice is never merged.
    const [keep, ...others] = [...group].sort((a, b) => filledFields(b.data) - filledFields(a.data) || a.rowNumber - b.rowNumber);
    for (const other of others) {
      for (const [field, value] of Object.entries(other.data)) {
        if (field === 'job' || field === 'jobTitle') continue;
        if (isEmptyValue(keep.data[field]) && !isEmptyValue(value)) keep.data[field] = value;
      }
      other.status = 'duplicate';
      other.duplicateOf = keep.rowNumber;
    }
    keep.issues.push({
      field: 'row',
      original: '',
      ...fixed(`Merged duplicate row${others.length > 1 ? 's' : ''} ${others.map((o) => o.rowNumber).join(', ')} (same email or phone)`),
    });
  }
}

function finalStatus(row) {
  if (['empty', 'duplicate', 'exists'].includes(row.status)) return row.status;
  if (row.issues.some((i) => i.severity === 'error')) return 'error';
  if (row.issues.some((i) => i.severity === 'warning')) return 'review';
  return 'ready';
}

/**
 * Cleans already-parsed rows (objects keyed by the original headers).
 * @param {object} options
 * @param {{_id, title, owner}[]} options.jobs   existing jobs to match titles against
 * @param {Set<string>} [options.existingEmails] emails already in the database (row is skipped, not overwritten)
 * @param {(job) => {allowed, reason}} [options.canAddToJob] permission check for the importing user
 */
export function cleanRows(rawRows, { jobs = [], existingEmails = new Set(), canAddToJob } = {}) {
  const headers = rawRows.length ? Object.keys(rawRows[0]) : [];
  const { mapping, unmapped } = mapHeaders(headers);

  // Row numbers match what the user sees in Excel: header is row 1.
  const rows = rawRows.map((raw, i) =>
    isBlankRow(raw) ? { rowNumber: i + 2, status: 'empty', data: {}, issues: [] } : cleanRow(raw, i + 2, mapping, { jobs }),
  );

  mergeDuplicates(rows);

  for (const row of rows) {
    if (row.status !== 'ready') continue;
    if (row.data.email && existingEmails.has(row.data.email)) {
      row.status = 'exists';
      continue;
    }
    if (row.data.job && canAddToJob) {
      const job = jobs.find((j) => String(j._id) === row.data.job);
      const permission = canAddToJob(job);
      if (!permission.allowed) row.issues.push({ field: 'job', original: row.data.jobTitle, ...error(permission.reason) });
    }
  }
  for (const row of rows) row.status = finalStatus(row);

  const count = (status) => rows.filter((r) => r.status === status).length;
  const allIssues = rows.filter((r) => !['empty', 'duplicate', 'exists'].includes(r.status)).flatMap((r) => r.issues);
  const summary = {
    totalRows: rows.length,
    ready: count('ready'),
    review: count('review'),
    error: count('error'),
    duplicate: count('duplicate'),
    exists: count('exists'),
    empty: count('empty'),
    fixes: allIssues.filter((i) => i.severity === 'fixed').length,
    warnings: allIssues.filter((i) => i.severity === 'warning').length,
    errors: allIssues.filter((i) => i.severity === 'error').length,
  };

  return { mapping, unmappedHeaders: unmapped, rows, summary };
}

/** Parses CSV text (handles quotes, BOM, Windows line endings) and cleans it. */
export function cleanCsv(text, options) {
  const parsed = Papa.parse(String(text).replace(/^﻿/, ''), {
    header: true,
    skipEmptyLines: false,
  });
  // A trailing newline produces one fully empty row; drop it so row numbers stay honest.
  const data = parsed.data.filter((row, i) => !(i === parsed.data.length - 1 && isBlankRow(row)));
  return cleanRows(data, options);
}
