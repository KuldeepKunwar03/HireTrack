import { Fragment, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, notifyDataChanged } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { formatExperience, formatNotice, formatPhone, formatSalary, STAGE_LABEL } from '../lib/format.js';
import { Badge, Button, Card, EmptyState, ErrorMessage, PageHeader } from '../components/ui.jsx';

const STATUS = {
  ready: { label: 'Ready', style: 'bg-emerald-50 text-emerald-700' },
  review: { label: 'Check', style: 'bg-amber-50 text-amber-800' },
  error: { label: "Can't import", style: 'bg-rose-50 text-rose-700' },
  duplicate: { label: 'Merged', style: 'bg-slate-100 text-slate-500' },
  exists: { label: 'Already exists', style: 'bg-slate-100 text-slate-500' },
  empty: { label: 'Blank row', style: 'bg-slate-100 text-slate-400' },
};
const SKIPPED = ['duplicate', 'exists', 'empty'];
const SEVERITY_RANK = { fixed: 1, warning: 2, error: 3 };
const CELL_STYLE = {
  fixed: 'bg-emerald-50/70',
  warning: 'bg-amber-100/70',
  error: 'bg-rose-100/70',
};
const ISSUE_TEXT = { fixed: 'text-emerald-700', warning: 'text-amber-800', error: 'text-rose-700' };

function statusOf(issues) {
  if (issues.some((i) => i.severity === 'error')) return 'error';
  if (issues.some((i) => i.severity === 'warning')) return 'review';
  return 'ready';
}

function Cell({ row, field, children }) {
  const issues = row.issues.filter((i) => i.field === field);
  const worst = issues.sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity])[0];
  const title = issues.map((i) => `${i.original ? `Was "${i.original}". ` : ''}${i.message}`).join('\n');
  return (
    <td className={`whitespace-nowrap px-2 py-1.5 ${worst ? CELL_STYLE[worst.severity] : ''}`} title={title || undefined}>
      {children ?? <span className="text-slate-300">—</span>}
    </td>
  );
}

function Summary({ summary, unmappedHeaders }) {
  const chips = [
    [summary.totalRows, 'rows in file', 'bg-slate-100 text-slate-700'],
    [summary.ready, 'ready', STATUS.ready.style],
    [summary.review, 'to check', STATUS.review.style],
    [summary.error, "can't import", STATUS.error.style],
    [summary.duplicate, 'duplicates merged', 'bg-slate-100 text-slate-600'],
    [summary.exists, 'already in HireTrack', 'bg-slate-100 text-slate-600'],
    [summary.empty, 'blank rows', 'bg-slate-100 text-slate-600'],
    [summary.fixes, 'values fixed automatically', 'bg-emerald-50 text-emerald-700'],
  ];
  return (
    <div className="mb-4 space-y-2">
      <div className="flex flex-wrap gap-2">
        {chips.map(([n, label, style]) => (
          <span key={label} className={`rounded-full px-2.5 py-1 text-xs font-medium ${style}`}>
            {n} {label}
          </span>
        ))}
      </div>
      {unmappedHeaders.length > 0 && (
        <p className="text-xs text-slate-500">
          Ignored columns we don&apos;t track: {unmappedHeaders.map((h) => `“${h}”`).join(', ')}
        </p>
      )}
      <p className="text-xs text-slate-500">
        Hover a highlighted cell to see the original value.{' '}
        <span className="rounded bg-emerald-50 px-1 text-emerald-700">fixed automatically</span>{' '}
        <span className="rounded bg-amber-100 px-1 text-amber-800">assumption, please check</span>{' '}
        <span className="rounded bg-rose-100 px-1 text-rose-700">blocks import</span>
      </p>
    </div>
  );
}

export default function ImportPage() {
  const { user } = useAuth();
  const [preview, setPreview] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [showSkipped, setShowSkipped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);

  const assignableJobs = useMemo(() => preview?.jobs.filter((j) => j.canAdd) ?? [], [preview]);

  if (user.role === 'viewer') return <EmptyState>Viewers can&apos;t import candidates.</EmptyState>;

  async function runPreview(file) {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const data = await api('/import/preview', { method: 'POST', form });
      setPreview(data);
      setSelected(new Set(data.rows.filter((r) => r.status === 'ready' || r.status === 'review').map((r) => r.rowNumber)));
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function useSample() {
    const res = await api('/import/sample', { raw: true });
    const blob = await res.blob();
    runPreview(new File([blob], 'messy_candidates.csv', { type: 'text/csv' }));
  }

  /** Lets the user fix "unknown job" or "not your job" by choosing a job they may add to. */
  function assignJob(rowNumber, jobId) {
    const job = preview.jobs.find((j) => j._id === jobId);
    const rows = preview.rows.map((row) => {
      if (row.rowNumber !== rowNumber) return row;
      const issues = [
        ...row.issues.filter((i) => i.field !== 'job'),
        { field: 'job', original: row.data.jobTitle, severity: 'fixed', message: `Job set to ${job.title} by you` },
      ];
      return { ...row, data: { ...row.data, job: jobId }, issues, status: statusOf(issues) };
    });
    setPreview({ ...preview, rows });
    const row = rows.find((r) => r.rowNumber === rowNumber);
    if (row.status !== 'error') setSelected(new Set([...selected, rowNumber]));
  }

  function toggle(rowNumber) {
    const next = new Set(selected);
    if (next.has(rowNumber)) next.delete(rowNumber);
    else next.add(rowNumber);
    setSelected(next);
  }

  async function commit() {
    setBusy(true);
    setError(null);
    try {
      const rows = preview.rows
        .filter((r) => selected.has(r.rowNumber) && !['error', ...SKIPPED].includes(r.status))
        .map(({ rowNumber, data }) => ({ rowNumber, data }));
      const res = await api('/import/commit', { method: 'POST', body: { rows } });
      setResult(res);
      setPreview(null);
      notifyDataChanged();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const visibleRows = preview?.rows.filter((r) => showSkipped || !SKIPPED.includes(r.status)) ?? [];
  const importCount = preview?.rows.filter((r) => selected.has(r.rowNumber) && !['error', ...SKIPPED].includes(r.status)).length ?? 0;

  return (
    <>
      <PageHeader
        title="Import candidates from CSV"
        subtitle="Upload a spreadsheet export. Nothing is saved until you review the cleaned rows and click Import."
      />

      <Card className="mb-6 flex flex-wrap items-center gap-3 p-4">
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700">
          Choose CSV file
          <input
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              if (e.target.files[0]) runPreview(e.target.files[0]);
              e.target.value = '';
            }}
          />
        </label>
        <span className="text-sm text-slate-500">or</span>
        <Button variant="secondary" onClick={useSample} disabled={busy}>
          Try the sample messy CSV
        </Button>
        {busy && <span className="text-sm text-slate-500">Working…</span>}
      </Card>

      <div className="mb-4">
        <ErrorMessage error={error} />
      </div>

      {result && (
        <Card className="mb-6 p-4">
          <p className="font-medium text-slate-900">
            Imported {result.created.length} candidate{result.created.length === 1 ? '' : 's'}
            {result.failed.length > 0 && `, ${result.failed.length} failed`}.
          </p>
          {result.failed.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-sm text-rose-700">
              {result.failed.map((f) => (
                <li key={f.rowNumber}>
                  Row {f.rowNumber} {f.name && `(${f.name})`}: {f.error}
                </li>
              ))}
            </ul>
          )}
          <Link to="/candidates" className="mt-2 inline-block text-sm text-indigo-700 hover:underline">
            View candidates →
          </Link>
        </Card>
      )}

      {preview && (
        <>
          <Summary summary={preview.summary} unmappedHeaders={preview.unmappedHeaders} />
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" checked={showSkipped} onChange={(e) => setShowSkipped(e.target.checked)} />
              Show skipped rows (merged duplicates, existing people, blank rows)
            </label>
            <Button onClick={commit} disabled={busy || importCount === 0}>
              Import {importCount} row{importCount === 1 ? '' : 's'}
            </Button>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-2 py-2" />
                  <th className="px-2 py-2 font-medium">Row</th>
                  <th className="px-2 py-2 font-medium">Status</th>
                  <th className="px-2 py-2 font-medium">Name</th>
                  <th className="px-2 py-2 font-medium">Email</th>
                  <th className="px-2 py-2 font-medium">Phone</th>
                  <th className="px-2 py-2 font-medium">Job</th>
                  <th className="px-2 py-2 font-medium">Stage</th>
                  <th className="px-2 py-2 font-medium">Notice</th>
                  <th className="px-2 py-2 font-medium">Exp.</th>
                  <th className="px-2 py-2 font-medium">Expected</th>
                  <th className="px-2 py-2 font-medium">Avail. from</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => {
                  const skipped = SKIPPED.includes(row.status);
                  const d = row.data;
                  const jobError = row.issues.some((i) => i.field === 'job' && i.severity === 'error');
                  const notes = row.issues.filter((i) => i.severity !== 'fixed' || i.field === 'row');
                  const autoFixes = row.issues.filter((i) => i.severity === 'fixed' && i.field !== 'row').length;
                  return (
                    <Fragment key={row.rowNumber}>
                    <tr className={`border-t border-slate-100 ${skipped ? 'text-slate-400' : 'text-slate-800'}`}>
                      <td className="px-2 py-1.5">
                        <input
                          type="checkbox"
                          aria-label={`Import row ${row.rowNumber}`}
                          disabled={skipped || row.status === 'error'}
                          checked={selected.has(row.rowNumber) && !skipped && row.status !== 'error'}
                          onChange={() => toggle(row.rowNumber)}
                        />
                      </td>
                      <td className="px-2 py-1.5 tabular-nums">{row.rowNumber}</td>
                      <td className="px-2 py-1.5">
                        <Badge className={STATUS[row.status].style}>{STATUS[row.status].label}</Badge>
                      </td>
                      {row.status === 'empty' ? (
                        <td colSpan={9} className="px-2 py-1.5 italic">
                          Nothing in this row
                        </td>
                      ) : (
                        <>
                          <Cell row={row} field="name">{d.name}</Cell>
                          <Cell row={row} field="email">{d.email}</Cell>
                          <Cell row={row} field="phone">{formatPhone(d.phone)}</Cell>
                          <Cell row={row} field="job">
                            {jobError && !skipped ? (
                              <select
                                className="rounded border border-rose-300 bg-white px-1 py-0.5 text-xs"
                                value=""
                                onChange={(e) => assignJob(row.rowNumber, e.target.value)}
                                aria-label={`Choose job for row ${row.rowNumber}`}
                              >
                                <option value="">{d.jobTitle ? `“${d.jobTitle}” → pick…` : 'Pick a job…'}</option>
                                {assignableJobs.map((j) => (
                                  <option key={j._id} value={j._id}>
                                    {j.title}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              preview.jobs.find((j) => j._id === d.job)?.title
                            )}
                          </Cell>
                          <Cell row={row} field="stage">{d.stage && STAGE_LABEL[d.stage]}</Cell>
                          <Cell row={row} field="noticePeriodDays">{d.noticePeriodDays != null ? formatNotice(d.noticePeriodDays) : null}</Cell>
                          <Cell row={row} field="experienceYears">{d.experienceYears != null ? formatExperience(d.experienceYears) : null}</Cell>
                          <Cell row={row} field="expectedSalary">{d.expectedSalary != null ? formatSalary(d.expectedSalary) : null}</Cell>
                          <Cell row={row} field="availableFrom">{d.availableFrom}</Cell>
                        </>
                      )}
                    </tr>
                    {row.status !== 'empty' && (
                      <tr className={skipped ? 'text-slate-400' : ''}>
                        <td colSpan={2} />
                        <td colSpan={10} className="px-2 pb-2 pt-0">
                          {row.status === 'duplicate' && <span>Same person as row {row.duplicateOf}; merged into it.</span>}
                          {row.status === 'exists' && <span>{d.email} is already in HireTrack; skipped, not overwritten.</span>}
                          {!skipped && (
                            <span className="flex flex-wrap gap-x-3 gap-y-0.5">
                              {notes.map((i, n) => (
                                <span key={n} className={ISSUE_TEXT[i.severity]}>
                                  {i.severity === 'error' ? '✕' : i.severity === 'warning' ? '!' : '✓'} {i.message}
                                </span>
                              ))}
                              {autoFixes > 0 && (
                                <span className="text-slate-400">
                                  ✓ {autoFixes} value{autoFixes === 1 ? '' : 's'} tidied automatically (hover the green cells)
                                </span>
                              )}
                            </span>
                          )}
                        </td>
                      </tr>
                    )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
