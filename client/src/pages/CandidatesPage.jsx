import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useFetch } from '../lib/useFetch.js';
import { availability, formatExperience, formatSalary, STAGE_LABEL, STAGES } from '../lib/format.js';
import { EmptyState, ErrorMessage, inputClass, Loading, PageHeader, StageBadge } from '../components/ui.jsx';

const FILTERS = ['q', 'stage', 'job', 'availableWithinDays'];

export default function CandidatesPage() {
  const navigate = useNavigate();
  // Filters live in the URL, so a filtered view can be bookmarked or linked to.
  const [params, setParams] = useSearchParams();
  const query = new URLSearchParams(FILTERS.flatMap((k) => (params.get(k) ? [[k, params.get(k)]] : []))).toString();
  const { data, error, loading } = useFetch(`/candidates${query ? `?${query}` : ''}`);
  const jobs = useFetch('/jobs');

  const setFilter = (key) => (e) => {
    const next = new URLSearchParams(params);
    if (e.target.value) next.set(key, e.target.value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  return (
    <>
      <PageHeader title="Candidates" subtitle="Everyone in every pipeline. Use the filters to answer quick questions." />

      <div className="mb-4 grid gap-2 sm:grid-cols-4">
        <input className={inputClass} placeholder="Search name, company, skill, city…" value={params.get('q') ?? ''} onChange={setFilter('q')} />
        <select className={inputClass} value={params.get('stage') ?? ''} onChange={setFilter('stage')} aria-label="Stage">
          <option value="">All stages</option>
          {STAGES.map((s) => (
            <option key={s} value={s}>
              {STAGE_LABEL[s]}
            </option>
          ))}
        </select>
        <select className={inputClass} value={params.get('job') ?? ''} onChange={setFilter('job')} aria-label="Job">
          <option value="">All jobs</option>
          {jobs.data?.jobs.map((j) => (
            <option key={j._id} value={j._id}>
              {j.title}
            </option>
          ))}
        </select>
        <select className={inputClass} value={params.get('availableWithinDays') ?? ''} onChange={setFilter('availableWithinDays')} aria-label="Availability">
          <option value="">Any availability</option>
          <option value="0">Can join now</option>
          <option value="15">Can join within 15 days</option>
          <option value="30">Can join within 30 days</option>
          <option value="60">Can join within 60 days</option>
        </select>
      </div>

      <ErrorMessage error={error} />
      {loading && !data && <Loading />}
      {data && data.candidates.length === 0 && <EmptyState>No candidates match these filters.</EmptyState>}

      {data?.candidates.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2 font-medium">Name</th>
                <th className="px-3 py-2 font-medium">Job</th>
                <th className="px-3 py-2 font-medium">Stage</th>
                <th className="px-3 py-2 font-medium">Can join</th>
                <th className="px-3 py-2 font-medium">Experience</th>
                <th className="px-3 py-2 font-medium">Expected</th>
                <th className="px-3 py-2 font-medium">Location</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.candidates.map((c) => {
                const avail = availability(c);
                return (
                  <tr key={c._id} className="cursor-pointer hover:bg-slate-50" onClick={() => navigate(`/candidates/${c._id}`)}>
                    <td className="px-3 py-2">
                      <Link to={`/candidates/${c._id}`} className="font-medium text-slate-900 hover:text-indigo-700" onClick={(e) => e.stopPropagation()}>
                        {c.name}
                      </Link>
                      <div className="text-xs text-slate-500">{c.currentCompany}</div>
                    </td>
                    <td className="px-3 py-2 text-slate-700">{c.job?.title}</td>
                    <td className="px-3 py-2">
                      <StageBadge stage={c.stage} />
                    </td>
                    <td className={`px-3 py-2 ${avail.tone}`}>{avail.label}</td>
                    <td className="px-3 py-2 text-slate-700">{formatExperience(c.experienceYears)}</td>
                    <td className="px-3 py-2 text-slate-700">{formatSalary(c.expectedSalary)}</td>
                    <td className="px-3 py-2 text-slate-700">{c.location || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {data && <p className="mt-2 text-xs text-slate-400">{data.candidates.length} candidates</p>}
    </>
  );
}
