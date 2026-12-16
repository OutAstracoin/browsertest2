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

export function parseAttachmentFilename(contentDisposition: string | null | undefined, fallback: string): string {
  if (!contentDisposition) return fallback;
  const quotedMatch = contentDisposition.match(/filename="([^"]+)"/i);
  if (quotedMatch?.[1]) return quotedMatch[1];
  const bareMatch = contentDisposition.match(/filename=([^;\s]+)/i);
  if (bareMatch?.[1]) return bareMatch[1].replace(/^['"]|['"]$/g, '');
  return fallback;
}

export function triggerClientBlobDownload(blob: Blob, filename: string): void {
  const blobUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = blobUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
}

export function triggerClientDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  triggerClientBlobDownload(blob, filename);
}
