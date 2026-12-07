const TOKEN_KEY = 'hiretrack.token';

export const tokenStore = {
  get: () => safe(() => localStorage.getItem(TOKEN_KEY)),
  set: (token) => safe(() => localStorage.setItem(TOKEN_KEY, token)),
  clear: () => safe(() => localStorage.removeItem(TOKEN_KEY)),
};

function safe(fn) {
  try {
    return fn();
  } catch {
    return null; // storage can be unavailable (private mode); the user just logs in again
  }
}

export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => {
  onUnauthorized = fn;
};

/** Small fetch wrapper: adds the token, sends JSON or FormData, and turns errors into ApiError. */
export async function api(path, { method = 'GET', body, form, raw } = {}) {
  const headers = {};
  const token = tokenStore.get();
  if (token) headers.Authorization = `Bearer ${token}`;

  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  const res = await fetch(`/api${path}`, { method, headers, body: payload });
  if (raw && res.ok) return res;
  if (res.status === 204) return null;

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token) onUnauthorized();
    throw new ApiError(res.status, data.error || res.statusText, data.details);
  }
  return data;
}

// Pages re-fetch when data changes elsewhere (e.g. an approved AI action), without a state library.
const DATA_CHANGED = 'hiretrack:data-changed';
export const notifyDataChanged = () => window.dispatchEvent(new Event(DATA_CHANGED));
export function onDataChanged(handler) {
  window.addEventListener(DATA_CHANGED, handler);
  return () => window.removeEventListener(DATA_CHANGED, handler);
}
