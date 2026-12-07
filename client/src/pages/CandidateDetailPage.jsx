import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, notifyDataChanged } from '../lib/api.js';
import { useFetch } from '../lib/useFetch.js';
import {
  availability,
  formatDate,
  formatDateTime,
  formatExperience,
  formatNotice,
  formatPhone,
  formatSalary,
  STAGE_LABEL,
  STAGES,
} from '../lib/format.js';
import CandidateForm from '../components/CandidateForm.jsx';
import { Badge, Button, Card, ErrorMessage, inputClass, Loading, PageHeader, StageBadge } from '../components/ui.jsx';

const VIA_LABEL = { ui: 'in the app', agent: 'via assistant (approved)', import: 'via CSV import', seed: 'demo data' };

function Detail({ label, children }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-sm text-slate-900">{children || '—'}</dd>
    </div>
  );
}

function StageMover({ candidate }) {
  const [stage, setStage] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setError(null);
    try {
      await api(`/candidates/${candidate._id}/stage`, { method: 'POST', body: { stage, reason: reason || undefined } });
      setStage('');
      setReason('');
      notifyDataChanged();
    } catch (err) {
      setError(err);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <div className="flex gap-2">
        <select className={inputClass} value={stage} onChange={(e) => setStage(e.target.value)} aria-label="New stage" required>
          <option value="">Move to…</option>
          {STAGES.filter((s) => s !== candidate.stage).map((s) => (
            <option key={s} value={s}>
              {STAGE_LABEL[s]}
            </option>
          ))}
        </select>
        <Button type="submit" disabled={!stage}>
          Move
        </Button>
      </div>
      <input className={inputClass} placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} />
      <ErrorMessage error={error} />
    </form>
  );
}

function NoteForm({ candidateId }) {
  const [text, setText] = useState('');
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setError(null);
    try {
      await api(`/candidates/${candidateId}/notes`, { method: 'POST', body: { text } });
      setText('');
      notifyDataChanged();
    } catch (err) {
      setError(err);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <textarea className={inputClass} rows={2} placeholder="Add a note…" value={text} onChange={(e) => setText(e.target.value)} required />
      <Button type="submit" variant="secondary" disabled={!text.trim()}>
        Add note
      </Button>
      <ErrorMessage error={error} />
    </form>
  );
}

export default function CandidateDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data, error } = useFetch(`/candidates/${id}`);
  const activity = useFetch(`/audit?entityId=${id}&limit=20`);
  const jobs = useFetch('/jobs');
  const [editing, setEditing] = useState(false);
  const [actionError, setActionError] = useState(null);

  if (error) return <ErrorMessage error={error} />;
  if (!data) return <Loading />;
  const c = data.candidate;
  const avail = availability(c);

  async function remove() {
    if (!window.confirm(`Delete ${c.name}? This cannot be undone.`)) return;
    try {
      await api(`/candidates/${c._id}`, { method: 'DELETE' });
      notifyDataChanged();
      navigate('/candidates');
    } catch (err) {
      setActionError(err);
    }
  }

  const editableJobs = jobs.data?.jobs.filter((j) => j.can.addCandidate || j._id === c.job?._id) ?? [];

  return (
    <>
      <PageHeader
        title={c.name}
        subtitle={
          <>
            {c.job ? <Link to={`/jobs/${c.job._id}`} className="hover:text-indigo-700">{c.job.title}</Link> : 'No job'}
            {c.currentCompany ? ` · currently at ${c.currentCompany}` : ''}
          </>
        }
        actions={
          <>
            {c.can.update && !editing && (
              <Button variant="secondary" onClick={() => setEditing(true)}>
                Edit details
              </Button>
            )}
            {c.can.delete && (
              <Button variant="danger" onClick={remove}>
                Delete
              </Button>
            )}
          </>
        }
      >
        <div className="mb-1">
          <StageBadge stage={c.stage} />
        </div>
      </PageHeader>
      <div className="mb-4">
        <ErrorMessage error={actionError} />
      </div>
      {!c.can.update && (
        <p className="mb-4 rounded-md bg-slate-100 px-3 py-2 text-sm text-slate-600">
          Read-only: only the job&apos;s owner or an admin can change this candidate.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card className="p-5">
            {editing ? (
              <CandidateForm
                mode="edit"
                initial={c}
                jobs={editableJobs}
                onCancel={() => setEditing(false)}
                onSubmit={async (patch) => {
                  if (Object.keys(patch).length) await api(`/candidates/${c._id}`, { method: 'PATCH', body: patch });
                  setEditing(false);
                  notifyDataChanged();
                }}
              />
            ) : (
              <dl className="grid gap-4 sm:grid-cols-3">
                <Detail label="Email">{c.email}</Detail>
                <Detail label="Phone">{formatPhone(c.phone)}</Detail>
                <Detail label="Location">{c.location}</Detail>
                <Detail label="Notice period">{formatNotice(c.noticePeriodDays)}</Detail>
                <Detail label="Can join">
                  <span className={avail.tone}>{avail.label}</span>
                  {c.availableFrom && <span className="text-slate-500"> · {formatDate(c.availableFrom)}</span>}
                </Detail>
                <Detail label="Experience">{formatExperience(c.experienceYears)}</Detail>
                <Detail label="Expected salary">{c.expectedSalary != null ? `${formatSalary(c.expectedSalary)} per year` : null}</Detail>
                <Detail label="Source">{c.source}</Detail>
                <Detail label="Added">{formatDate(c.createdAt)}</Detail>
                <div className="sm:col-span-3">
                  <dt className="mb-1 text-xs text-slate-500">Skills</dt>
                  <dd className="flex flex-wrap gap-1">
                    {c.skills?.length ? c.skills.map((s) => <Badge key={s}>{s}</Badge>) : <span className="text-sm">—</span>}
                  </dd>
                </div>
              </dl>
            )}
          </Card>

          <Card className="p-5">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Notes</h2>
            {c.can.addNote && (
              <div className="mb-4">
                <NoteForm candidateId={c._id} />
              </div>
            )}
            {c.notes.length === 0 && <p className="text-sm text-slate-400">No notes yet.</p>}
            <ul className="space-y-3">
              {[...c.notes].reverse().map((n) => (
                <li key={n._id} className="rounded-md bg-slate-50 p-3">
                  <p className="whitespace-pre-wrap text-sm text-slate-800">{n.text}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {n.authorName} · {formatDateTime(n.createdAt)} · {VIA_LABEL[n.via]}
                  </p>
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <div className="space-y-4">
          {c.can.moveStage && (
            <Card className="p-5">
              <h2 className="mb-3 text-sm font-semibold text-slate-900">Move stage</h2>
              <StageMover candidate={c} />
            </Card>
          )}
          {!c.can.moveStage && c.can.update && c.stage === 'hired' && (
            <Card className="p-4 text-sm text-slate-600">Only an admin can move a candidate out of Hired.</Card>
          )}

          <Card className="p-5">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Stage history</h2>
            <ol className="space-y-3 border-l border-slate-200 pl-4">
              {[...c.stageHistory].reverse().map((h, i) => (
                <li key={i} className="relative">
                  <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-indigo-400" />
                  <p className="text-sm text-slate-800">
                    {h.from ? (
                      <>
                        {STAGE_LABEL[h.from]} → <strong>{STAGE_LABEL[h.to]}</strong>
                      </>
                    ) : (
                      <>
                        Added as <strong>{STAGE_LABEL[h.to]}</strong>
                      </>
                    )}
                  </p>
                  {h.reason && <p className="text-xs italic text-slate-600">“{h.reason}”</p>}
                  <p className="text-xs text-slate-500">
                    {h.byName} · {formatDateTime(h.at)} · {VIA_LABEL[h.via]}
                  </p>
                </li>
              ))}
            </ol>
          </Card>

          <Card className="p-5">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Audit log</h2>
            {activity.data?.entries.length === 0 && <p className="text-sm text-slate-400">No changes recorded yet.</p>}
            <ul className="space-y-2">
              {activity.data?.entries.map((e) => (
                <li key={e._id} className="text-xs text-slate-600">
                  <span className="text-slate-800">{e.summary}</span>
                  <br />
                  {e.userName} · {formatDateTime(e.createdAt)} · {VIA_LABEL[e.via]}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
