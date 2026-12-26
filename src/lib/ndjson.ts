export async function* readNdjson<T>(
  stream: ReadableStream<Uint8Array>,
): AsyncGenerator<T, void, unknown> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const parseLine = (rawLine: string): T | undefined => {
    const line = rawLine.replace(/\r$/, '').trim();
    if (!line) return undefined;
    return JSON.parse(line) as T;
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (value) buffer += decoder.decode(value, { stream: true });
      if (done) buffer += decoder.decode();

      let newlineIndex = buffer.indexOf('\n');
      while (newlineIndex >= 0) {
        const parsed = parseLine(buffer.slice(0, newlineIndex));
        buffer = buffer.slice(newlineIndex + 1);
        newlineIndex = buffer.indexOf('\n');
        if (parsed !== undefined) yield parsed;
      }

      if (done) {
        const tail = parseLine(buffer);
        buffer = '';
        if (tail !== undefined) yield tail;
        break;
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export function encodeNdjsonLines(events: unknown[]): Uint8Array {
  const text = events.map((event) => `${JSON.stringify(event)}\n`).join('');
  return new TextEncoder().encode(text);
}
