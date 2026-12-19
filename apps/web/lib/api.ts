export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
    readonly issues?: { path: string; message: string }[],
  ) {
    super(message);
  }
}

interface ApiInit extends Omit<RequestInit, 'body'> {
  json?: unknown;
  body?: BodyInit;
}

export async function api<T>(path: string, init: ApiInit = {}): Promise<T> {
  const { json, ...rest } = init;
  const headers = new Headers(rest.headers);
  let body = rest.body;
  if (json !== undefined) {
    headers.set('content-type', 'application/json');
    body = JSON.stringify(json);
  }
  const res = await fetch(`/api${path}`, { ...rest, headers, body, credentials: 'same-origin', cache: 'no-store' });
  if (res.status === 401 && !path.startsWith('/auth/') && !path.startsWith('/public/')) {
    window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const issues = data.issues as { path: string; message: string }[] | undefined;
    const detail = issues?.length ? ` ${issues.map((i) => `${i.path} : ${i.message}`).join(' · ')}` : '';
    throw new ApiError(res.status, `${String(data.message ?? 'Erreur inattendue.')}${detail}`, data.error as string, issues);
  }
  return data as T;
}

export const fetcher = <T,>(path: string) => api<T>(path);

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Erreur inattendue.';
}
