import { useState } from 'react';
import { useAuth } from '../lib/auth.jsx';
import { Button, Card, ErrorMessage, Field, inputClass } from '../components/ui.jsx';

const DEMO_ACCOUNTS = [
  { email: 'admin@hiretrack.dev', role: 'Admin', note: 'Can do everything' },
  { email: 'riya@hiretrack.dev', role: 'Recruiter', note: 'Owns Frontend Engineer and Product Designer' },
  { email: 'arjun@hiretrack.dev', role: 'Recruiter', note: 'Owns Backend Engineer and Data Analyst' },
  { email: 'viewer@hiretrack.dev', role: 'Viewer', note: 'Read-only' },
];
const DEMO_PASSWORD = 'password123';

export default function LoginPage() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(emailToUse = email, passwordToUse = password) {
    setBusy(true);
    setError(null);
    try {
      await login(emailToUse, passwordToUse);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center gap-2">
          <img src="/favicon.svg" alt="" className="h-8 w-8" />
          <div>
            <h1 className="text-lg font-semibold text-slate-900">HireTrack</h1>
            <p className="text-sm text-slate-500">Recruiting tracker with an assistant that shows its sources</p>
          </div>
        </div>

        <Card className="p-6">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <Field label="Email">
              <input className={inputClass} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </Field>
            <Field label="Password">
              <input
                className={inputClass}
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </Field>
            <ErrorMessage error={error} />
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>
        </Card>

        <Card className="mt-4 p-4">
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">
            Demo accounts · password <code className="rounded bg-slate-100 px-1">{DEMO_PASSWORD}</code>
          </p>
          <ul className="divide-y divide-slate-100">
            {DEMO_ACCOUNTS.map((account) => (
              <li key={account.email}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setEmail(account.email);
                    setPassword(DEMO_PASSWORD);
                    submit(account.email, DEMO_PASSWORD);
                  }}
                  className="flex w-full items-center justify-between gap-3 py-2 text-left text-sm hover:bg-slate-50"
                >
                  <span>
                    <span className="font-medium text-slate-800">{account.role}</span>
                    <span className="block text-xs text-slate-500">{account.note}</span>
                  </span>
                  <span className="text-xs text-indigo-600">{account.email} →</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
