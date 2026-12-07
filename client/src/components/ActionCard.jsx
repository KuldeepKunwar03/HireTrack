import { useState } from 'react';
import { api, notifyDataChanged } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { Button } from './ui.jsx';

const STATUS_STYLE = {
  pending: 'bg-amber-50 text-amber-800 ring-amber-200',
  approved: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  rejected: 'bg-slate-100 text-slate-600 ring-slate-200',
  expired: 'bg-slate-100 text-slate-600 ring-slate-200',
  failed: 'bg-rose-50 text-rose-700 ring-rose-200',
};
const STATUS_LABEL = {
  pending: 'Waiting for your approval',
  approved: 'Approved and applied',
  rejected: 'Rejected, nothing changed',
  expired: 'Expired, nothing changed',
  failed: 'Not applied',
};

/**
 * A change the assistant proposed. Nothing happens until the user clicks Approve, which calls the
 * API directly; the server re-checks permissions and that the data hasn't changed.
 */
export default function ActionCard({ action, onChange }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function decide(decision) {
    setBusy(true);
    setError(null);
    try {
      const { action: updated } = await api(`/actions/${action._id}/${decision}`, { method: 'POST' });
      onChange(updated);
      if (decision === 'approve') notifyDataChanged();
    } catch (err) {
      setError(err.message);
      // The server is the source of truth: show the outcome it reported.
      if (err.status === 410) onChange({ ...action, status: 'expired' });
      else if (err.status === 403 || err.status === 409) onChange({ ...action, status: 'failed', error: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`mt-2 rounded-md p-3 ring-1 ring-inset ${STATUS_STYLE[action.status] ?? STATUS_STYLE.pending}`}>
      <p className="text-xs font-semibold uppercase tracking-wide opacity-80">Proposed change · {STATUS_LABEL[action.status] ?? action.status}</p>
      <p className="mt-1 text-sm font-medium text-slate-900">{action.summary}</p>
      {action.args?.reason && <p className="text-xs italic text-slate-600">Reason: {action.args.reason}</p>}
      {action.status === 'pending' && (
        <>
          <div className="mt-2 flex gap-2">
            <Button variant="success" disabled={busy} onClick={() => decide('approve')}>
              Approve
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => decide('reject')}>
              Reject
            </Button>
          </div>
          <p className="mt-1 text-xs text-slate-500">Expires {formatDateTime(action.expiresAt)}</p>
        </>
      )}
      {(error || action.error) && <p className="mt-2 text-xs text-rose-700">{error || action.error}</p>}
    </div>
  );
}
