import { describe, expect, it } from 'vitest';
import { readNdjson } from '../src/lib/ndjson';

async function collectFromChunks(chunks: Uint8Array[]): Promise<unknown[]> {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
  const items: unknown[] = [];
  for await (const item of readNdjson<unknown>(stream)) items.push(item);
  return items;
}

describe('readNdjson', () => {
  it('handles arbitrary byte boundaries, CRLF and multibyte text', async () => {
    const text = '{"type":"delta","text":"你好"}\r\n{"type":"done","n":2}\n{"tail":true}';
    const bytes = new TextEncoder().encode(text);
    const chunks: Uint8Array[] = [];
    let index = 0;
    const sizes = [1, 2, 7, 3, 5, 11, 1, 2, 4, 9];
    let step = 0;
    while (index < bytes.length) {
      const size = sizes[step % sizes.length]!;
      chunks.push(bytes.slice(index, index + size));
      index += size;
      step += 1;
    }
    const items = await collectFromChunks(chunks);
    expect(items).toEqual([
      { type: 'delta', text: '你好' },
      { type: 'done', n: 2 },
      { tail: true },
    ]);
  });

  it('ignores empty lines', async () => {
    const bytes = new TextEncoder().encode('\n{"a":1}\n\n\n{"b":2}\n');
    expect(await collectFromChunks([bytes])).toEqual([{ a: 1 }, { b: 2 }]);
  });

  it('rejects malformed JSON instead of silently dropping it', async () => {
    const bytes = new TextEncoder().encode('{bad}\n');
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });
    await expect(async () => {
      for await (const _ of readNdjson<unknown>(stream)) {
        // consume
      }
    }).rejects.toThrow();
  });
});
