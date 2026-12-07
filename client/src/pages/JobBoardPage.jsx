import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, notifyDataChanged } from '../lib/api.js';
import { useFetch } from '../lib/useFetch.js';
import { availability, formatExperience, STAGE_LABEL, STAGES } from '../lib/format.js';
import { Badge, Button, ErrorMessage, Loading, PageHeader } from '../components/ui.jsx';

function CandidateCard({ candidate, onError }) {
  const [busy, setBusy] = useState(false);
  const avail = availability(candidate);

  async function move(stage) {
    setBusy(true);
    try {
      await api(`/candidates/${candidate._id}/stage`, { method: 'POST', body: { stage } });
      notifyDataChanged();
    } catch (err) {
      onError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-md border border-slate-200 bg-white p-3 shadow-xs">
      <Link to={`/candidates/${candidate._id}`} className="font-medium text-slate-900 hover:text-indigo-700">
        {candidate.name}
      </Link>
      <p className="truncate text-xs text-slate-500">
        {[candidate.currentCompany, formatExperience(candidate.experienceYears)].filter((x) => x && x !== '—').join(' · ')}
      </p>
      <p className={`mt-1 text-xs ${avail.tone}`}>{avail.label}</p>
      {candidate.can.moveStage && (
        <select
          aria-label={`Move ${candidate.name} to stage`}
          className="mt-2 w-full rounded border border-slate-200 bg-slate-50 px-1.5 py-1 text-xs"
          value={candidate.stage}
          disabled={busy}
          onChange={(e) => move(e.target.value)}
        >
          {STAGES.map((s) => (
            <option key={s} value={s}>
              {s === candidate.stage ? `${STAGE_LABEL[s]} (current)` : `Move to ${STAGE_LABEL[s]}`}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

export default function JobBoardPage() {
  const { id } = useParams();
  const job = useFetch(`/jobs/${id}`);
  const list = useFetch(`/candidates?job=${id}`);
  const [error, setError] = useState(null);

  if (job.error) return <ErrorMessage error={job.error} />;
  if (!job.data) return <Loading />;
  const { job: j } = job.data;
  const candidates = list.data?.candidates ?? [];

  async function toggleStatus() {
    setError(null);
    try {
      await api(`/jobs/${id}`, { method: 'PATCH', body: { status: j.status === 'open' ? 'closed' : 'open' } });
      notifyDataChanged();
    } catch (err) {
      setError(err);
    }
  }

  return (
    <>
      <PageHeader
        title={j.title}
        subtitle={`${[j.department, j.location].filter(Boolean).join(' · ')} · Owner: ${j.owner?.name ?? '—'}`}
        actions={
          <>
            {j.can.update && (
              <Button variant="secondary" onClick={toggleStatus}>
                {j.status === 'open' ? 'Close job' : 'Reopen job'}
              </Button>
            )}
            {j.can.addCandidate && (
              <Link to={`/candidates/new?job=${id}`}>
                <Button>Add candidate</Button>
              </Link>
            )}
          </>
        }
      >
        <Link to="/jobs" className="mb-1 inline-block text-sm text-slate-500 hover:text-slate-800">
          ← Jobs
        </Link>
      </PageHeader>

      {!j.can.addCandidate && (
        <p className="mb-4 rounded-md bg-slate-100 px-3 py-2 text-sm text-slate-600">
          You can view this pipeline, but only its owner or an admin can change it.
        </p>
      )}
      {j.status === 'closed' && <Badge className="mb-4 bg-slate-200 text-slate-700">This job is closed</Badge>}
      <div className="mb-4">
        <ErrorMessage error={error || list.error} />
      </div>

      <div className="overflow-x-auto pb-2">
        <div className="grid min-w-[960px] grid-cols-6 gap-3">
          {STAGES.map((stage) => {
            const inStage = candidates.filter((c) => c.stage === stage);
            return (
              <section key={stage} className="rounded-lg bg-slate-100/70 p-2">
                <h2 className="mb-2 flex items-center justify-between px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {STAGE_LABEL[stage]}
                  <span className="rounded-full bg-white px-1.5 text-slate-600">{inStage.length}</span>
                </h2>
                <div className="space-y-2">
                  {inStage.map((c) => (
                    <CandidateCard key={c._id} candidate={c} onError={setError} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </>
  );
}
