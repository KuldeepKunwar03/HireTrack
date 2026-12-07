import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  cleanCsv,
  cleanEmail,
  cleanName,
  cleanPhone,
  cleanSkills,
  mapHeaders,
  matchJob,
  normalizeStage,
  parseDate,
  parseExperience,
  parseNoticePeriod,
  parseSalary,
} from '../src/services/csvCleaner.js';

const jobs = [
  { _id: 'fe', title: 'Frontend Engineer', owner: 'riya' },
  { _id: 'design', title: 'Product Designer', owner: 'riya' },
  { _id: 'be', title: 'Backend Engineer', owner: 'arjun' },
  { _id: 'data', title: 'Data Analyst', owner: 'arjun' },
];

describe('mapHeaders', () => {
  it('maps messy header variants to our fields and reports the rest', () => {
    const { mapping, unmapped } = mapHeaders(['Full Name', 'E-mail ', 'Phone No.', 'Applied For', 'Exp', 'Internal Ref']);
    expect(mapping).toEqual({
      'Full Name': 'name',
      'E-mail ': 'email',
      'Phone No.': 'phone',
      'Applied For': 'job',
      Exp: 'experience',
    });
    expect(unmapped).toEqual(['Internal Ref']);
  });
});

describe('cleanName', () => {
  it.each([
    ['  AMIT KUMAR ', 'Amit Kumar'],
    ['meera pillai', 'Meera Pillai'],
    ['sharma, kavya', 'Kavya Sharma'],
    ["o'brien-smith", "O'Brien-Smith"],
    ['Priya   Sharma', 'Priya Sharma'],
  ])('%j → %j', (raw, expected) => {
    expect(cleanName(raw).value).toBe(expected);
  });

  it('leaves mixed-case names alone (McDonald stays McDonald)', () => {
    expect(cleanName('Ronald McDonald')).toEqual({ value: 'Ronald McDonald' });
  });

  it('flags a missing name as an error', () => {
    expect(cleanName('  ').issue.severity).toBe('error');
  });
});

describe('cleanEmail', () => {
  it.each([
    ['Amit.Kumar@Example.com ', 'amit.kumar@example.com'],
    ['deepak.rao[at]example.com', 'deepak.rao@example.com'],
    ['mailto:harsh.v@example.com', 'harsh.v@example.com'],
    ['john at example.com', 'john@example.com'],
  ])('%j → %j', (raw, expected) => {
    expect(cleanEmail(raw).value).toBe(expected);
  });

  it('blanks invalid emails with a warning instead of keeping garbage', () => {
    expect(cleanEmail('arjun.nair@example')).toMatchObject({ value: '', issue: { severity: 'warning' } });
  });

  it('treats N/A as empty', () => {
    expect(cleanEmail('N/A')).toEqual({ value: '' });
  });
});

describe('cleanPhone', () => {
  it.each([
    ['98765 43210', '+919876543210'],
    ['09123456789', '+919123456789'],
    ['+91-99887-76655', '+919988776655'],
    ['919988776655', '+919988776655'],
    ['+44 7700 900123', '+447700900123'],
    ['0044 7700 900123', '+447700900123'],
  ])('%j → %j', (raw, expected) => {
    expect(cleanPhone(raw).value).toBe(expected);
  });

  it('refuses numbers mangled into scientific notation by Excel', () => {
    const result = cleanPhone('9.87654E+09');
    expect(result.value).toBe('');
    expect(result.issue.message).toMatch(/scientific notation/);
  });

  it('blanks numbers that are too short', () => {
    expect(cleanPhone('12345')).toMatchObject({ value: '', issue: { severity: 'warning' } });
  });
});

describe('parseNoticePeriod', () => {
  it.each([
    ['Immediate', 0],
    ['Immediately', 0],
    ['0', 0],
    ['0 days', 0],
    ['30 days', 30],
    ['15d', 15],
    ['2 months', 60],
    ['1 mo', 30],
    ['6 wks', 42],
    ['45', 45],
    ['Serving notice - 20 days left', 20],
    ['Notice: 30 days (negotiable)', 30],
  ])('%j → %d days', (raw, days) => {
    expect(parseNoticePeriod(raw).value).toBe(days);
  });

  it('uses the upper bound of a range, and says so', () => {
    const result = parseNoticePeriod('30-45 days');
    expect(result.value).toBe(45);
    expect(result.issue).toMatchObject({ severity: 'warning', message: expect.stringMatching(/upper bound/) });
  });

  it('reads a small bare number as months, with a warning', () => {
    expect(parseNoticePeriod('3')).toMatchObject({ value: 90, issue: { severity: 'warning' } });
  });

  it('marks missing or unreadable values as unknown', () => {
    expect(parseNoticePeriod('N/A').value).toBeNull();
    expect(parseNoticePeriod('').value).toBeNull();
    expect(parseNoticePeriod('whenever').value).toBeNull();
  });
});

describe('parseExperience', () => {
  it.each([
    ['3 yrs', 3],
    ['2y 6m', 2.5],
    ['2 yrs 6 months', 2.5],
    ['18 months', 1.5],
    ['1.5 years', 1.5],
    ['5+', 5],
    ['fresher', 0],
    ['7', 7],
  ])('%j → %d years', (raw, years) => {
    expect(parseExperience(raw).value).toBe(years);
  });

  it('uses the lower bound of a range', () => {
    expect(parseExperience('3-5 years')).toMatchObject({ value: 3, issue: { severity: 'warning' } });
  });
});

describe('parseSalary (INR per year)', () => {
  it.each([
    ['12 LPA', 1_200_000],
    ['12.5 LPA', 1_250_000],
    ['18L', 1_800_000],
    ['7.5 lakhs', 750_000],
    ['₹9,50,000', 950_000],
    ['15,00,000', 1_500_000],
    ['1.2 cr', 12_000_000],
    ['85k/month', 1_020_000],
  ])('%j → %d', (raw, value) => {
    expect(parseSalary(raw).value).toBe(value);
  });

  it('assumes lakhs for a bare small number, with a warning', () => {
    expect(parseSalary('20')).toMatchObject({ value: 2_000_000, issue: { severity: 'warning' } });
  });

  it('does not guess exchange rates', () => {
    expect(parseSalary('$40k')).toMatchObject({ value: null, issue: { severity: 'warning' } });
  });
});

describe('parseDate', () => {
  it.each([
    ['2026-12-10', '2026-12-10'],
    ['15/01/2027', '2027-01-15'],
    ['Jan 5, 2027', '2027-01-05'],
    ['5 January 2027', '2027-01-05'],
    ['05-Jan-27', '2027-01-05'],
    ['46400', '2027-01-13'], // Excel serial number
  ])('%j → %s', (raw, expected) => {
    expect(parseDate(raw).value).toBe(expected);
  });

  it('reads ambiguous day/month as DD/MM and flags it', () => {
    expect(parseDate('03/04/2027')).toMatchObject({ value: '2027-04-03', issue: { severity: 'warning' } });
  });

  it('reads MM/DD when the day is obviously second', () => {
    expect(parseDate('12/25/2026')).toMatchObject({ value: '2026-12-25', issue: { severity: 'warning' } });
  });

  it('rejects impossible dates instead of rolling them over', () => {
    expect(parseDate('31/02/2027')).toMatchObject({ value: null, issue: { severity: 'warning' } });
  });
});

describe('normalizeStage', () => {
  it.each([
    ['Applied', 'applied'],
    ['Phone Screen', 'screening'],
    ['shortlisted', 'screening'],
    ['Tech Interview', 'interview'],
    ['R1', 'interview'],
    ['TECHNICAL ROUND', 'interview'],
    ['Offered', 'offer'],
    ['offer accepted', 'hired'],
    ['offer declined', 'rejected'],
    ['rej', 'rejected'],
    ['Not Selected', 'rejected'],
  ])('%j → %s', (raw, stage) => {
    expect(normalizeStage(raw).value).toBe(stage);
  });

  it('defaults unknown stages to applied with a warning', () => {
    expect(normalizeStage('On Hold')).toMatchObject({ value: 'applied', issue: { severity: 'warning' } });
  });
});

describe('cleanSkills', () => {
  it('splits on , ; | and removes case-insensitive duplicates', () => {
    expect(cleanSkills('React, JavaScript, react').value).toEqual(['React', 'JavaScript']);
    expect(cleanSkills('Node.js | MongoDB | Redis').value).toEqual(['Node.js', 'MongoDB', 'Redis']);
    expect(cleanSkills('Vue; CSS').value).toEqual(['Vue', 'CSS']);
  });
});

describe('matchJob', () => {
  it.each([
    ['Frontend Engineer', 'fe'],
    ['frontend engineer ', 'fe'],
    ['Front-End Engineer', 'fe'],
    ['FE Engineer', 'fe'],
    ['Backend Engg', 'be'],
  ])('%j → %s', (raw, id) => {
    expect(matchJob(raw, jobs).value._id).toBe(id);
  });

  it('matches a near title only when exactly one job fits, with a warning', () => {
    expect(matchJob('Sr. Data Analyst', jobs)).toMatchObject({ value: { _id: 'data' }, issue: { severity: 'warning' } });
  });

  it('never invents a job', () => {
    expect(matchJob('DevOps Engineer', jobs)).toMatchObject({ value: null, issue: { severity: 'error' } });
  });
});

describe('cleanCsv on the sample messy file', () => {
  const text = fs.readFileSync(new URL('../src/seed/data/messy_candidates.csv', import.meta.url), 'utf8');
  const existingEmails = new Set(['priya.sharma@example.com', 'rahul.verma@example.com']);
  const result = cleanCsv(text, { jobs, existingEmails });
  const row = (n) => result.rows.find((r) => r.rowNumber === n);

  it('accounts for every row', () => {
    expect(result.summary).toMatchObject({ totalRows: 35, empty: 2, duplicate: 2, exists: 2, error: 3 });
    expect(result.unmappedHeaders).toEqual(['Internal Ref']);
  });

  it('merges duplicates by email and by phone, keeping the most complete row', () => {
    expect(row(8)).toMatchObject({ status: 'duplicate', duplicateOf: 3 }); // same email as row 3
    expect(row(32)).toMatchObject({ status: 'duplicate', duplicateOf: 2 }); // same phone as row 2
    expect(row(3).issues.some((i) => /Merged duplicate row 8/.test(i.message))).toBe(true);
  });

  it('skips people already in the database rather than overwriting them', () => {
    expect(row(17)).toMatchObject({ status: 'exists', data: { name: 'Priya Sharma' } });
  });

  it('produces clean, typed data for a messy row', () => {
    expect(row(2).data).toMatchObject({
      name: 'Amit Kumar',
      email: 'amit.kumar@example.com',
      phone: '+919876543210',
      job: 'fe',
      stage: 'applied',
      noticePeriodDays: 30,
      experienceYears: 3,
      expectedSalary: 1_200_000,
      currentCompany: 'Infosys',
      location: 'Bengaluru',
      skills: ['React', 'JavaScript'],
    });
  });

  it("marks rows for another recruiter's job as errors when a permission check is given", () => {
    const asRiya = cleanCsv(text, {
      jobs,
      existingEmails,
      canAddToJob: (job) => (job.owner === 'riya' ? { allowed: true } : { allowed: false, reason: 'not your job' }),
    });
    const deepak = asRiya.rows.find((r) => r.rowNumber === 4);
    expect(deepak.status).toBe('error');
    expect(deepak.issues.at(-1).message).toBe('not your job');
  });

  it('title-cases lowercase companies and shouty cities, but keeps company acronyms', () => {
    expect(row(2).data.currentCompany).toBe('Infosys'); // "infosys"
    expect(row(30).data.location).toBe('Pune'); // "PUNE"
    expect(row(36).data.currentCompany).toBe('TCS'); // stays an acronym
  });

  it('handles a BOM and Windows line endings', () => {
    const csv = '﻿Name,Email,Role\r\nA Person,a@example.com,Data Analyst\r\n';
    const out = cleanCsv(csv, { jobs });
    expect(out.rows).toHaveLength(1);
    expect(out.rows[0].data).toMatchObject({ name: 'A Person', email: 'a@example.com', job: 'data', stage: 'applied' });
  });
});
