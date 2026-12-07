import { useState } from 'react';
import { STAGE_LABEL, STAGES } from '../lib/format.js';
import { Button, ErrorMessage, Field, inputClass } from './ui.jsx';

const toDateInput = (value) => (value ? new Date(value).toISOString().slice(0, 10) : '');

function toForm(c = {}) {
  return {
    name: c.name ?? '',
    email: c.email ?? '',
    phone: c.phone ?? '',
    job: c.job?._id ?? c.job ?? '',
    stage: c.stage ?? 'applied',
    noticePeriodDays: c.noticePeriodDays ?? '',
    availableFrom: toDateInput(c.availableFrom),
    experienceYears: c.experienceYears ?? '',
    expectedSalaryLakhs: c.expectedSalary != null ? c.expectedSalary / 1e5 : '',
    currentCompany: c.currentCompany ?? '',
    location: c.location ?? '',
    skills: (c.skills ?? []).join(', '),
    source: c.source ?? '',
  };
}

const num = (v) => (v === '' || v === null ? null : Number(v));

function toPayload(form) {
  return {
    name: form.name,
    email: form.email,
    phone: form.phone,
    job: form.job,
    stage: form.stage,
    noticePeriodDays: num(form.noticePeriodDays),
    availableFrom: form.availableFrom || null,
    experienceYears: num(form.experienceYears),
    expectedSalary: form.expectedSalaryLakhs === '' ? null : Math.round(Number(form.expectedSalaryLakhs) * 1e5),
    currentCompany: form.currentCompany,
    location: form.location,
    skills: form.skills
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    source: form.source,
  };
}

/**
 * Create or edit a candidate. When editing, only changed fields are sent, so that e.g. changing the
 * notice period lets the server recompute availability instead of re-sending the old date.
 */
export default function CandidateForm({ initial, jobs, mode, onSubmit, onCancel }) {
  const [form, setForm] = useState(() => toForm(initial));
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const payload = toPayload(form);
      if (mode === 'edit') {
        const before = toPayload(toForm(initial));
        delete payload.stage;
        for (const key of Object.keys(payload)) {
          if (JSON.stringify(payload[key]) === JSON.stringify(before[key])) delete payload[key];
        }
      }
      await onSubmit(payload);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      <Field label="Full name">
        <input className={inputClass} value={form.name} onChange={set('name')} required />
      </Field>
      <Field label="Job">
        <select className={inputClass} value={form.job} onChange={set('job')} required>
          <option value="" disabled>
            Choose a job…
          </option>
          {jobs.map((j) => (
            <option key={j._id} value={j._id}>
              {j.title}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Email">
        <input className={inputClass} type="email" value={form.email} onChange={set('email')} />
      </Field>
      <Field label="Phone">
        <input className={inputClass} value={form.phone} onChange={set('phone')} placeholder="+91…" />
      </Field>
      {mode === 'create' && (
        <Field label="Stage">
          <select className={inputClass} value={form.stage} onChange={set('stage')}>
            {STAGES.map((s) => (
              <option key={s} value={s}>
                {STAGE_LABEL[s]}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label="Notice period (days)" hint="0 = can join immediately">
        <input className={inputClass} type="number" min="0" max="365" value={form.noticePeriodDays} onChange={set('noticePeriodDays')} />
      </Field>
      <Field label="Available from" hint="Leave empty to use today + notice period">
        <input className={inputClass} type="date" value={form.availableFrom} onChange={set('availableFrom')} />
      </Field>
      <Field label="Experience (years)">
        <input className={inputClass} type="number" min="0" max="60" step="0.5" value={form.experienceYears} onChange={set('experienceYears')} />
      </Field>
      <Field label="Expected salary (lakhs per year)">
        <input className={inputClass} type="number" min="0" step="0.5" value={form.expectedSalaryLakhs} onChange={set('expectedSalaryLakhs')} />
      </Field>
      <Field label="Current company">
        <input className={inputClass} value={form.currentCompany} onChange={set('currentCompany')} />
      </Field>
      <Field label="Location">
        <input className={inputClass} value={form.location} onChange={set('location')} />
      </Field>
      <Field label="Skills" hint="Comma separated">
        <input className={inputClass} value={form.skills} onChange={set('skills')} />
      </Field>
      <Field label="Source">
        <input className={inputClass} value={form.source} onChange={set('source')} placeholder="LinkedIn, Referral…" />
      </Field>
      <div className="sm:col-span-2">
        <ErrorMessage error={error} />
      </div>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" disabled={busy}>
          {mode === 'create' ? 'Add candidate' : 'Save changes'}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
