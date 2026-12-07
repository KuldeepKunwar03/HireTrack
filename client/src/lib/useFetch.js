import { useCallback, useEffect, useState } from 'react';
import { api, onDataChanged } from './api.js';

/** Loads `path` from the API and re-loads it whenever data changes anywhere in the app. */
export function useFetch(path) {
  const [state, setState] = useState({ data: null, error: null, loading: Boolean(path) });
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (!path) return undefined;
    let cancelled = false;
    setState((s) => ({ ...s, loading: true }));
    api(path).then(
      (data) => !cancelled && setState({ data, error: null, loading: false }),
      (error) => !cancelled && setState({ data: null, error, loading: false }),
    );
    return () => {
      cancelled = true;
    };
  }, [path, tick]);

  useEffect(() => onDataChanged(reload), [reload]);

  return { ...state, reload };
}
