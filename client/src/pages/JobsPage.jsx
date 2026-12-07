import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, notifyDataChanged } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useFetch } from '../lib/useFetch.js';
import { STAGE_BAR, STAGE_LABEL, STAGES } from '../lib/format.js';
import { Badge, Button, Card, EmptyState, ErrorMessage, Field, inputClass, Loading, PageHeader } from '../components/ui.jsx';

function PipelineBar({ counts }) {
  const total = STAGES.reduce((sum, s) => sum + (counts[s] || 0), 0);
  if (!total) return <div className="h-2 rounded-full bg-slate-100" />;
  return (
    <div className="flex h-2 overflow-hidden rounded-full bg-slate-100">
      {STAGES.map((stage) =>
        counts[stage] ? (
          <div
            key={stage}
            className={STAGE_BAR[stage]}
            style={{ width: `${(counts[stage] / total) * 100}%` }}
            title={`${STAGE_LABEL[stage]}: ${counts[stage]}`}
          />
        ) : null,
      )}
    </div>
  );
}

function NewJobForm({ onDone }) {
  const { user } = useAuth();
  const { data: usersData } = useFetch(user.role === 'admin' ? '/users' : null);
  const [form, setForm] = useState({ title: '', department: '', location: '', owner: '' });
  const [error, setError] = useState(null);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError(null);
    try {
      const body = { title: form.title, department: form.department, location: form.location };
      if (form.owner) body.owner = form.owner;
      await api('/jobs', { method: 'POST', body });
      notifyDataChanged();
      onDone();
    } catch (err) {
      setError(err);
    }
  }

  const owners = usersData?.users.filter((u) => u.role !== 'viewer') ?? [];
  return (
    <Card className="mb-6 p-4">
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-4">
        <Field label="Title">
          <input className={inputClass} value={form.title} onChange={set('title')} required autoFocus />
        </Field>
        <Field label="Department">
          <input className={inputClass} value={form.department} onChange={set('department')} />
        </Field>
        <Field label="Location">
          <input className={inputClass} value={form.location} onChange={set('location')} />
        </Field>
        {user.role === 'admin' ? (
          <Field label="Owner (recruiter)">
            <select className={inputClass} value={form.owner} onChange={set('owner')}>
              <option value="">Me</option>
              {owners.map((u) => (
                <option key={u._id} value={u._id}>
                  {u.name}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <div />
        )}
        <div className="flex gap-2 sm:col-span-4">
          <Button type="submit">Create job</Button>
          <Button variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        </div>
        <div className="sm:col-span-4">
          <ErrorMessage error={error} />
        </div>
      </form>
    </Card>
  );
}

export default function JobsPage() {
  const { user } = useAuth();
  const { data, error, loading } = useFetch('/jobs');
  const [creating, setCreating] = useState(false);

  return (
    <>
      <PageHeader
        title="Jobs"
        subtitle="Open roles and where their candidates are in the pipeline"
        actions={
          user.role !== 'viewer' &&
          !creating && <Button onClick={() => setCreating(true)}>New job</Button>
        }
      />
      {creating && <NewJobForm onDone={() => setCreating(false)} />}
      <ErrorMessage error={error} />
      {loading && !data && <Loading />}
      {data && data.jobs.length === 0 && <EmptyState>No jobs yet.</EmptyState>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {data?.jobs.map((job) => {
          const total = STAGES.reduce((sum, s) => sum + job.stageCounts[s], 0);
          const active = total - job.stageCounts.hired - job.stageCounts.rejected;
          return (
            <Link key={job._id} to={`/jobs/${job._id}`}>
              <Card className="h-full p-4 transition hover:border-indigo-300 hover:shadow-sm">
                <div className="mb-1 flex items-start justify-between gap-2">
                  <h2 className="font-medium text-slate-900">{job.title}</h2>
                  {job.status === 'closed' ? <Badge>Closed</Badge> : <Badge className="bg-emerald-50 text-emerald-700">Open</Badge>}
                </div>
                <p className="text-sm text-slate-500">{[job.department, job.location].filter(Boolean).join(' · ') || '—'}</p>
                <div className="mt-4">
                  <PipelineBar counts={job.stageCounts} />
                </div>
                <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                  <span>
                    {active} active · {total} total
                  </span>
                  <span>
                    {job.can.update && user.role === 'recruiter' ? (
                      <span className="font-medium text-emerald-700">Your job</span>
                    ) : (
                      `Owner: ${job.owner?.name ?? '—'}`
                    )}
                  </span>
                </div>
              </Card>
            </Link>
          );
        })}
      </div>
    </>
  );
}
