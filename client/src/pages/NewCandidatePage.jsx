import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, notifyDataChanged } from '../lib/api.js';
import { useFetch } from '../lib/useFetch.js';
import CandidateForm from '../components/CandidateForm.jsx';
import { Card, EmptyState, Loading, PageHeader } from '../components/ui.jsx';

export default function NewCandidatePage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { data } = useFetch('/jobs');
  if (!data) return <Loading />;

  // Only offer jobs the server says this user may add candidates to.
  const jobs = data.jobs.filter((j) => j.can.addCandidate);
  if (!jobs.length) return <EmptyState>You don&apos;t have permission to add candidates to any job.</EmptyState>;

  return (
    <>
      <PageHeader title="Add candidate" />
      <Card className="max-w-3xl p-5">
        <CandidateForm
          mode="create"
          jobs={jobs}
          initial={{ job: params.get('job') ?? '' }}
          onCancel={() => navigate(-1)}
          onSubmit={async (payload) => {
            const { candidate } = await api('/candidates', { method: 'POST', body: payload });
            notifyDataChanged();
            navigate(`/candidates/${candidate._id}`);
          }}
        />
      </Card>
    </>
  );
}
