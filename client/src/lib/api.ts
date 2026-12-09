// REST-Aufrufe für den Adminbereich. Das Token liegt nur in der Sitzung dieses Tabs.
const KEY = 'cw:admin-token';

export const adminToken = {
  get: () => sessionStorage.getItem(KEY),
  set: (t: string) => sessionStorage.setItem(KEY, t),
  clear: () => sessionStorage.removeItem(KEY),
};

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch('/api/admin' + path, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: {
      'Content-Type': 'application/json',
      ...(adminToken.get() ? { Authorization: 'Bearer ' + adminToken.get() } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path !== '/login') adminToken.clear();
    throw new ApiError(data.error ?? `Fehler ${res.status}`, res.status);
  }
  return data as T;
}
