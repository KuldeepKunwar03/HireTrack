import { useState } from 'react';
import { api, notifyDataChanged } from '../lib/api.js';
import { useFetch } from '../lib/useFetch.js';
import { formatDateTime } from '../lib/format.js';
import { Button, Card, EmptyState, ErrorMessage, inputClass, Loading, PageHeader } from '../components/ui.jsx';

function Passages({ documentId }) {
  const { data, error } = useFetch(`/documents/${documentId}`);
  if (error) return <ErrorMessage error={error} />;
  if (!data) return <Loading />;
  return (
    <ol className="mt-3 space-y-2">
      {data.chunks.map((c) => (
        <li key={c.index} id={`passage-${documentId}-${c.index}`} className="rounded-md bg-slate-50 p-3 text-sm">
          <p className="mb-1 text-xs font-medium text-slate-500">
            Passage #{c.index} {c.heading && `· ${c.heading}`}
          </p>
          <p className="whitespace-pre-wrap text-slate-800">{c.text}</p>
        </li>
      ))}
    </ol>
  );
}

function RetrievalTester() {
  const [q, setQ] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  async function search(e) {
    e.preventDefault();
    setError(null);
    try {
      setResult(await api(`/documents/search?q=${encodeURIComponent(q)}`));
    } catch (err) {
      setError(err);
    }
  }

  return (
    <Card className="p-5">
      <h2 className="text-sm font-semibold text-slate-900">Test retrieval</h2>
      <p className="mb-3 text-xs text-slate-500">
        See exactly which passages the assistant gets for a question, and how similar each one is.
      </p>
      <form onSubmit={search} className="flex gap-2">
        <input className={inputClass} placeholder="e.g. how much notice buyout do we pay?" value={q} onChange={(e) => setQ(e.target.value)} />
        <Button type="submit" variant="secondary" disabled={q.trim().length < 2}>
          Search
        </Button>
      </form>
      <div className="mt-3">
        <ErrorMessage error={error} />
      </div>
      {result && (
        <div className="mt-3 space-y-2">
          {result.passages.length === 0 && (
            <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">
              No passage scored above {result.minScore}. The assistant would answer “I don&apos;t know” for policy questions like this.
            </p>
          )}
          {result.passages.map((p) => (
            <div key={p.sourceId} className="rounded-md bg-slate-50 p-3 text-sm">
              <p className="mb-1 flex justify-between text-xs text-slate-500">
                <span>
                  {p.filename} · {p.heading} · passage #{p.index}
                </span>
                <span className="font-medium tabular-nums text-slate-700">similarity {p.score.toFixed(2)}</span>
              </p>
              <p className="whitespace-pre-wrap text-slate-800">{p.text}</p>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export default function DocumentsPage() {
  const { data, error, loading } = useFetch('/documents');
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);

  async function upload(file) {
    setBusy(true);
    setActionError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      await api('/documents', { method: 'POST', form });
      notifyDataChanged();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(false);
    }
  }

  async function remove(doc) {
    if (!window.confirm(`Delete ${doc.filename}? The assistant will no longer be able to cite it.`)) return;
    try {
      await api(`/documents/${doc._id}`, { method: 'DELETE' });
      notifyDataChanged();
    } catch (err) {
      setActionError(err);
    }
  }

  return (
    <>
      <PageHeader
        title="Policy documents"
        subtitle="The assistant searches these to answer policy questions, and cites the passage it used."
        actions={
          data?.can.upload && (
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700">
              {busy ? 'Indexing…' : 'Upload PDF, Markdown or text'}
              <input
                type="file"
                accept=".pdf,.md,.markdown,.txt"
                className="sr-only"
                disabled={busy}
                onChange={(e) => {
                  if (e.target.files[0]) upload(e.target.files[0]);
                  e.target.value = '';
                }}
              />
            </label>
          )
        }
      />
      {data && !data.can.upload && (
        <p className="mb-4 rounded-md bg-slate-100 px-3 py-2 text-sm text-slate-600">Only an admin can upload or delete policy documents.</p>
      )}
      <div className="mb-4">
        <ErrorMessage error={error || actionError} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          {loading && !data && <Loading />}
          {data?.documents.length === 0 && <EmptyState>No documents yet. The assistant can only answer questions about live data.</EmptyState>}
          {data?.documents.map((doc) => (
            <Card key={doc._id} className="p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-medium text-slate-900">{doc.filename}</p>
                  <p className="text-xs text-slate-500">
                    {doc.chunkCount} passages · uploaded by {doc.uploadedByName} · {formatDateTime(doc.createdAt)}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button variant="ghost" onClick={() => setOpen(open === doc._id ? null : doc._id)}>
                    {open === doc._id ? 'Hide passages' : 'View passages'}
                  </Button>
                  {data.can.delete && (
                    <Button variant="danger" onClick={() => remove(doc)}>
                      Delete
                    </Button>
                  )}
                </div>
              </div>
              {open === doc._id && <Passages documentId={doc._id} />}
            </Card>
          ))}
        </div>
        <div>
          <RetrievalTester />
        </div>
      </div>
    </>
  );
}
