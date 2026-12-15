export async function apiJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
    ...options,
  });

  const contentType = res.headers.get('content-type') || '';
  const rawText = await res.text();
  let parsed: unknown = null;

  if (rawText.trim().length > 0 && contentType.includes('application/json')) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }
  } else if (rawText.trim().startsWith('{') || rawText.trim().startsWith('[')) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }
  }

  if (!res.ok) {
    const errMsg =
      parsed && typeof parsed === 'object' && 'error' in parsed && typeof (parsed as { error?: unknown }).error === 'string'
        ? (parsed as { error: string }).error
        : rawText.trim().slice(0, 180) || `Request failed (${res.status})`;
    throw new Error(errMsg);
  }

  return (parsed ?? {}) as T;
}

export function triggerClientDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
