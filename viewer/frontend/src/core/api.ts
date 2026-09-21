import { useCallback, useEffect, useRef, useState } from 'react';
export class ApiError extends Error { constructor(message: string, public status: number) { super(message); } }
export function apiUrl(base: string, path: string) { return base.replace(/\/$/, '') + path; }
export async function request<T = any>(base: string, path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(apiUrl(base, path), options);
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.ok === false) throw new ApiError(data?.error || `HTTP ${response.status}`, response.status);
  return data as T;
}
const writes = new Map<string, Promise<any>>();
export function post<T = any>(base: string, path: string, body: unknown): Promise<T> {
  const serialized = JSON.stringify(body);
  const key = JSON.stringify([base,path,serialized]);
  const pending = writes.get(key);
  if (pending) return pending;
  const operation = request<T>(base, path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: serialized })
    .finally(() => writes.delete(key));
  writes.set(key, operation);
  return operation;
}
// Identity guard handles even transports that complete after abort.
export function useResource<T>(base: string, path: string | null) {
  const [revision, refresh] = useState(0);
  const [state, setState] = useState<{key: string; data?: T; error?: string; loading: boolean}>({key: '', loading: false});
  const key = base + '|' + path + '|' + revision;
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    let active = true;
    setState({ key, loading: true });
    request<T>(base, path, {signal: controller.signal}).then(
      data => { if (active) setState({key, data, loading: false}); },
      error => { if (active) setState({key, error: String(error.message || error), loading: false}); },
    );
    return () => { active = false; controller.abort(); };
  }, [key, base, path]);
  const current = state.key === key && path ? state : {data: undefined, error: undefined, loading: Boolean(path)};
  return {data: current.data, error: current.error, loading: current.loading, reload: useCallback(() => refresh(n => n + 1), [])};
}
export function useOperation() {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (operation: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { await operation(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { lock.current = false; setBusy(false); }
  };
  return {busy, error, run, clearError: () => setError('')};
}
