export const STAGES = ['applied', 'screening', 'interview', 'offer', 'hired', 'rejected'];

export const STAGE_LABEL = {
  applied: 'Applied',
  screening: 'Screening',
  interview: 'Interview',
  offer: 'Offer',
  hired: 'Hired',
  rejected: 'Rejected',
};

export const STAGE_STYLE = {
  applied: 'bg-slate-100 text-slate-700 ring-slate-200',
  screening: 'bg-sky-50 text-sky-800 ring-sky-200',
  interview: 'bg-violet-50 text-violet-800 ring-violet-200',
  offer: 'bg-amber-50 text-amber-800 ring-amber-200',
  hired: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  rejected: 'bg-rose-50 text-rose-700 ring-rose-200',
};

export const STAGE_BAR = {
  applied: 'bg-slate-300',
  screening: 'bg-sky-400',
  interview: 'bg-violet-400',
  offer: 'bg-amber-400',
  hired: 'bg-emerald-500',
  rejected: 'bg-rose-300',
};

/** INR per year → "₹12.5 L" / "₹1.2 Cr" (how Indian recruiters talk about CTC). */
export function formatSalary(value) {
  if (value === null || value === undefined) return '—';
  const lakhs = value / 1e5;
  if (lakhs >= 100) return `₹${(lakhs / 100).toFixed(2).replace(/\.?0+$/, '')} Cr`;
  return `₹${Math.round(lakhs * 10) / 10} L`;
}

export function formatDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatDateTime(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

const DAY = 24 * 60 * 60 * 1000;
const startOfDay = (d) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};

/** "+919876543210" → "+91 98765 43210" for reading; other numbers are shown as stored. */
export function formatPhone(phone) {
  if (!phone) return '';
  const m = /^\+91(\d{5})(\d{5})$/.exec(phone);
  return m ? `+91 ${m[1]} ${m[2]}` : phone;
}

/** "Available now" / "in 12 days" / "Unknown", with a colour hint. */
export function availability(candidate) {
  if (candidate.stage === 'hired' || candidate.stage === 'rejected') return { label: '—', tone: 'text-slate-400' };
  if (!candidate.availableFrom) return { label: 'Unknown', tone: 'text-slate-400' };
  const days = Math.round((startOfDay(candidate.availableFrom) - startOfDay(new Date())) / DAY);
  if (days <= 0) return { label: 'Available now', tone: 'text-emerald-700' };
  return { label: `In ${days} day${days === 1 ? '' : 's'}`, tone: days <= 30 ? 'text-emerald-700' : 'text-slate-600' };
}

export const formatNotice = (days) =>
  days === null || days === undefined ? '—' : days === 0 ? 'Immediate' : `${days} days`;

export const formatExperience = (years) =>
  years === null || years === undefined ? '—' : `${years} yr${years === 1 ? '' : 's'}`;
