export function base64ToBytes(base64: string): Uint8Array {
  if (!base64) return new Uint8Array(0);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function formatHexAsciiDump(bytes: Uint8Array, maxBytes = 2048): string {
  if (!bytes || bytes.length === 0) return '(empty 0-byte frame)';
  const limit = Math.min(bytes.length, maxBytes);
  const lines: string[] = [];
  for (let offset = 0; offset < limit; offset += 16) {
    const chunk = bytes.subarray(offset, Math.min(offset + 16, limit));
    const addr = offset.toString(16).padStart(4, '0');
    const hexParts: string[] = [];
    let ascii = '';
    for (let i = 0; i < 16; i++) {
      if (i < chunk.length) {
        const b = chunk[i];
        hexParts.push(b.toString(16).padStart(2, '0'));
        ascii += b >= 0x20 && b <= 0x7e ? String.fromCharCode(b) : '.';
      } else {
        hexParts.push('  ');
        ascii += ' ';
      }
      if (i === 7) hexParts.push('');
    }
    lines.push(`${addr}  ${hexParts.join(' ')}  |${ascii}|`);
  }
  if (bytes.length > limit) {
    lines.push(`... (${bytes.length - limit} more bytes truncated in preview)`);
  }
  return lines.join('\n');
}

export function decodeWebSocketBinaryBase64(base64: string): {
  byteLength: number;
  hexDump: string;
  utf8Preview: string;
  hasPrintableText: boolean;
} {
  const bytes = base64ToBytes(base64);
  const hexDump = formatHexAsciiDump(bytes);
  let utf8Preview = '';
  try {
    utf8Preview = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    utf8Preview = '';
  }
  const printableCount = Array.from(bytes).filter((b) => (b >= 0x20 && b <= 0x7e) || b === 0x0a || b === 0x0d || b === 0x09).length;
  const hasPrintableText = bytes.length > 0 && printableCount / bytes.length >= 0.6;
  return {
    byteLength: bytes.length,
    hexDump,
    utf8Preview,
    hasPrintableText,
  };
}

export function formatWebSocketTextPayload(text: string): {
  formatted: string;
  isJson: boolean;
  preview: string;
  byteLength: number;
} {
  const raw = text ?? '';
  const byteLength = new TextEncoder().encode(raw).length;
  const trimmed = raw.trim();
  let formatted = raw;
  let isJson = false;
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try {
      const parsed = JSON.parse(trimmed);
      formatted = JSON.stringify(parsed, null, 2);
      isJson = true;
    } catch {
      isJson = false;
    }
  }
  const singleLine = raw.replace(/\s+/g, ' ').trim();
  const preview = singleLine.length > 90 ? `${singleLine.slice(0, 87)}...` : singleLine || '(empty text frame)';
  return {
    formatted,
    isJson,
    preview,
    byteLength,
  };
}
