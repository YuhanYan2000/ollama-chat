import { createServer, type Server, type ServerResponse } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MAX_IMAGE_BYTES } from '../shared/images';
import type {
  ConversationDetail,
  ConversationSummary,
  StatusResponse,
  StreamEvent,
} from '../shared/types';
import { buildApp } from '../server/app';
import type { AppConfig } from '../server/config';
import { readNdjson } from '../src/lib/ndjson';

const QWEN = 'qwen4:35b-a3b-q4_K_M';
const OTHER = 'small:latest';

interface RecordedRequest {
  method: string;
  url: string;
  body: Record<string, unknown> | null;
}

interface ChatRequestBody {
  model: string;
  messages: Array<{ role: string; content: string; images?: string[] }>;
  stream: boolean;
  think: boolean;
  options: { num_ctx: number; num_predict: number };
}

type ChatResponder = (request: RecordedRequest, response: ServerResponse) => void | Promise<void>;

const cleanups: Array<() => Promise<void>> = [];
let harnessCounter = 0;
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const PNG_BASE64 = PNG_BYTES.toString('base64');

function pngPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    mimeType: 'image/png',
    data: PNG_BASE64,
    width: 100,
    height: 80,
    name: 'pixel.png',
    ...overrides,
  };
}

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch {
      // Keep cleaning the remaining harnesses.
    }
  }
});

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    if (!server.listening) {
      resolve();
      return;
    }
    server.close(() => resolve());
    server.closeAllConnections();
  });
}

function sendJson(response: ServerResponse, status: number, payload: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(payload));
}

function assistantLine(content: string, done = false, extra: Record<string, unknown> = {}): string {
  return `${JSON.stringify({
    model: QWEN,
    created_at: new Date().toISOString(),
    message: { role: 'assistant', content },
    done,
    ...extra,
  })}\n`;
}

function streamNormal(response: ServerResponse, chunks: string[]): void {
  response.writeHead(200, { 'content-type': 'application/x-ndjson' });
  for (const chunk of chunks) response.write(assistantLine(chunk));
  response.end(
    assistantLine('', true, {
      done_reason: 'stop',
      total_duration: 2_000_000_000,
      load_duration: 0,
      prompt_eval_count: 10,
      prompt_eval_duration: 100_000_000,
      eval_count: 2,
      eval_duration: 1_000_000_000,
    }),
  );
}

function tag(name: string, modifiedAt: string, size: number, parameterSize: string) {
  return {
    name,
    model: name,
    modified_at: modifiedAt,
    size,
    digest: 'abc123',
    details: {
      format: 'gguf',
      family: 'qwen4exp',
      families: ['qwen4exp'],
      parameter_size: parameterSize,
      quantization_level: 'Q4_K_M',
    },
  };
}

interface Harness {
  url: string;
  config: AppConfig;
  requests: RecordedRequest[];
  stopOllama: () => Promise<void>;
}

async function createHarness(
  options: {
    onChat?: ChatResponder;
    contextTokens?: number;
    onRestart?: () => void | Promise<void>;
  } = {},
): Promise<Harness> {
  harnessCounter += 1;
  const tempDir = mkdtempSync(path.join(os.tmpdir(), `ollama-chat-api-${harnessCounter}-`));
  const requests: RecordedRequest[] = [];
  let ollamaClosed = false;

  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      let body: Record<string, unknown> | null = null;
      try {
        body = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
      } catch {
        body = null;
      }
      const record: RecordedRequest = {
        method: request.method ?? 'GET',
        url: request.url ?? '/',
        body,
      };
      requests.push(record);
      void (async () => {
        if (record.url === '/api/version') {
          sendJson(response, 200, { version: '0.40.25' });
        } else if (record.url === '/api/tags') {
          sendJson(response, 200, {
            models: [
              tag('small:latest', '2026-12-01T00:00:00Z', 4_000_000_000, '4B'),
              tag(QWEN, '2026-12-24T10:00:00Z', 36_078_191_648, '56.4B'),
            ],
          });
        } else if (record.url === '/api/chat') {
          if (options.onChat) await options.onChat(record, response);
          else streamNormal(response, ['你好', '！']);
        } else {
          sendJson(response, 404, { error: 'not found' });
        }
      })().catch(() => {
        if (!response.headersSent) response.writeHead(500);
        response.end();
      });
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const ollamaPort = (server.address() as AddressInfo).port;
  const config: AppConfig = {
    rootDir: process.cwd(),
    host: '127.0.0.1',
    port: 0,
    ollamaUrl: `http://127.0.0.1:${ollamaPort}`,
    dataDir: tempDir,
    dbPath: path.join(tempDir, 'chat.sqlite'),
    contextTokens: options.contextTokens ?? 4096,
    distDir: path.join(tempDir, 'no-dist'),
  };
  const app = await buildApp({
    config,
    ...(options.onRestart ? { onRestart: options.onRestart } : {}),
  });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const appPort = (app.server.address() as AddressInfo).port;

  let harnessClosed = false;
  async function stopOllama(): Promise<void> {
    if (ollamaClosed) return;
    ollamaClosed = true;
    await closeServer(server);
  }
  async function close(): Promise<void> {
    if (harnessClosed) return;
    harnessClosed = true;
    await app.close();
    await stopOllama();
    rmSync(tempDir, { recursive: true, force: true });
  }
  cleanups.push(close);

  return {
    url: `http://127.0.0.1:${appPort}`,
    config,
    requests,
    stopOllama,
  };
}

async function collectStream(response: Response): Promise<StreamEvent[]> {
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toContain('application/x-ndjson');
  const events: StreamEvent[] = [];
  for await (const event of readNdjson<StreamEvent>(response.body!)) events.push(event);
  return events;
}

async function post(
  harness: Harness,
  pathname: string,
  body: unknown,
  init: RequestInit = {},
): Promise<Response> {
  return fetch(`${harness.url}${pathname}`, {
    method: 'POST',
    ...init,
    headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
    body: JSON.stringify(body),
  });
}

async function createConversation(harness: Harness, model = QWEN): Promise<ConversationSummary> {
  const response = await post(harness, '/api/conversations', { model });
  expect(response.status).toBe(201);
  const payload = (await response.json()) as { conversation: ConversationSummary };
  return payload.conversation;
}

async function getDetail(harness: Harness, id: string): Promise<ConversationDetail> {
  const response = await fetch(`${harness.url}/api/conversations/${id}`);
  expect(response.status).toBe(200);
  return (await response.json()) as ConversationDetail;
}

async function waitFor<T>(
  probe: () => Promise<T | null | undefined>,
  timeoutMs = 4000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown = null;
  while (Date.now() < deadline) {
    try {
      const value = await probe();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error(`condition not met in ${timeoutMs}ms: ${String(lastError ?? '')}`);
}

describe('status and conversation lifecycle', () => {
  it('normalizes local models and chooses the bundled Qwen model by preference', async () => {
    const harness = await createHarness();
    const response = await fetch(`${harness.url}/api/status`);
    expect(response.status).toBe(200);
    const status = (await response.json()) as StatusResponse;
    expect(status.ollamaReachable).toBe(true);
    expect(status.ollamaVersion).toBe('0.40.25');
    expect(status.preferredModel).toBe(QWEN);
    expect(status.contextTokens).toBe(4096);
    expect(status.models.map((model) => model.name)).toEqual([QWEN, OTHER]);
    expect(status.models[0]).toMatchObject({
      parameterSize: '56.4B',
      quantization: 'Q4_K_M',
      family: 'qwen4exp',
      sizeBytes: 36_078_191_648,
    });
  });

  it('creates, streams, reloads, renames, changes model and deletes a conversation', async () => {
    const harness = await createHarness();
    const conversation = await createConversation(harness);
    expect(conversation.title).toBe('新对话');
    expect(conversation.messageCount).toBe(0);

    const response = await post(
      harness,
      `/api/conversations/${conversation.id}/messages`,
      { content: '你好，介绍一下自己' },
    );
    const events = await collectStream(response);
    expect(events.map((event) => event.type)).toEqual(['start', 'delta', 'delta', 'done']);
    const start = events[0];
    const done = events[3];
    if (start?.type !== 'start' || done?.type !== 'done') throw new Error('unexpected event shape');

    expect(start.conversation.title).toBe('你好，介绍一下自己');
    expect(start.userMessage).toMatchObject({ role: 'user', content: '你好，介绍一下自己', status: 'complete' });
    expect(start.assistantMessage.status).toBe('streaming');
    expect(start.context).toMatchObject({ contextTokens: 4096, omittedMessages: 0 });
    expect(start.assistantMessage.meta.omittedMessages).toBe(0);

    expect(events[1]).toMatchObject({ type: 'delta', text: '你好' });
    expect(events[2]).toMatchObject({ type: 'delta', text: '！' });
    expect(done.message).toMatchObject({ role: 'assistant', content: '你好！', status: 'complete' });
    expect(done.message.meta).toMatchObject({
      evalCount: 2,
      promptEvalCount: 10,
      tokensPerSecond: 2,
      doneReason: 'stop',
      durationMs: 2000,
      model: QWEN,
      omittedMessages: 0,
    });
    expect(done.conversation.messageCount).toBe(2);
    expect(done.conversation.preview).toBe('你好！');

    const chatRequests = harness.requests.filter((request) => request.url === '/api/chat');
    expect(chatRequests).toHaveLength(1);
    const chatBody = chatRequests[0]!.body as unknown as ChatRequestBody;
    expect(chatBody.model).toBe(QWEN);
    expect(chatBody.stream).toBe(true);
    expect(chatBody.think).toBe(false);
    expect(chatBody.messages).toEqual([{ role: 'user', content: '你好，介绍一下自己' }]);
    expect(chatBody.options.num_ctx).toBe(4096);
    expect(chatBody.options.num_predict).toBeGreaterThan(128);

    const detail = await getDetail(harness, conversation.id);
    expect(detail.messages).toHaveLength(2);
    expect(detail.messages[0]?.role).toBe('user');
    expect(detail.messages[1]?.content).toBe('你好！');
    expect(detail.messages[1]?.status).toBe('complete');

    const listResponse = await fetch(`${harness.url}/api/conversations`);
    const list = (await listResponse.json()) as { items: ConversationSummary[] };
    expect(list.items).toHaveLength(1);
    expect(list.items[0]?.preview).toBe('你好！');

    const renameResponse = await fetch(`${harness.url}/api/conversations/${conversation.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: '  新标题  ' }),
    });
    expect(renameResponse.status).toBe(200);
    expect(((await renameResponse.json()) as { conversation: ConversationSummary }).conversation.title).toBe(
      '新标题',
    );

    const modelResponse = await fetch(`${harness.url}/api/conversations/${conversation.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: OTHER }),
    });
    expect(modelResponse.status).toBe(200);
    expect(
      ((await modelResponse.json()) as { conversation: ConversationSummary }).conversation.model,
    ).toBe(OTHER);

    const deleteResponse = await fetch(`${harness.url}/api/conversations/${conversation.id}`, {
      method: 'DELETE',
    });
    expect(deleteResponse.status).toBe(204);
    const missing = await fetch(`${harness.url}/api/conversations/${conversation.id}`);
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as { error: { code: string } }).error.code).toBe('NOT_FOUND');
    const emptyList = (await (await fetch(`${harness.url}/api/conversations`)).json()) as {
      items: ConversationSummary[];
    };
    expect(emptyList.items).toEqual([]);
  });
});

describe('offline and upstream failures', () => {
  it('reports offline status and persists an OLLAMA_OFFLINE error event', async () => {
    const harness = await createHarness();
    await harness.stopOllama();

    const status = (await (await fetch(`${harness.url}/api/status`)).json()) as StatusResponse;
    expect(status.ollamaReachable).toBe(false);
    expect(status.models).toEqual([]);
    expect(status.error?.code).toBe('OLLAMA_OFFLINE');

    const conversation = await createConversation(harness);
    const events = await collectStream(
      await post(harness, `/api/conversations/${conversation.id}/messages`, { content: '还在吗？' }),
    );
    expect(events.map((event) => event.type)).toEqual(['start', 'error']);
    const errorEvent = events[1];
    if (errorEvent?.type !== 'error') throw new Error('expected error event');
    expect(errorEvent.error.code).toBe('OLLAMA_OFFLINE');
    expect(errorEvent.message.status).toBe('error');
    expect(errorEvent.message.content).toBe('');

    const detail = await getDetail(harness, conversation.id);
    expect(detail.messages).toHaveLength(2);
    expect(detail.messages[1]).toMatchObject({
      role: 'assistant',
      status: 'error',
      meta: { error: { code: 'OLLAMA_OFFLINE' } },
    });
  });

  it('maps an upstream 404 to MODEL_NOT_FOUND', async () => {
    const harness = await createHarness({
      onChat: (_request, response) => {
        sendJson(response, 404, { error: `model "${QWEN}" not found, try pulling it first` });
      },
    });
    const conversation = await createConversation(harness);
    const events = await collectStream(
      await post(harness, `/api/conversations/${conversation.id}/messages`, { content: '你好' }),
    );
    expect(events.map((event) => event.type)).toEqual(['start', 'error']);
    const errorEvent = events[1];
    if (errorEvent?.type !== 'error') throw new Error('expected error event');
    expect(errorEvent.error.code).toBe('MODEL_NOT_FOUND');
    expect(errorEvent.error.message).toContain('找不到模型');
    const detail = await getDetail(harness, conversation.id);
    expect(detail.messages[1]?.status).toBe('error');
    expect(detail.messages[1]?.meta.error?.code).toBe('MODEL_NOT_FOUND');
  });

  it('keeps the partial reply and reports an error object inside a 200 stream', async () => {
    const harness = await createHarness({
      onChat: (_request, response) => {
        response.writeHead(200, { 'content-type': 'application/x-ndjson' });
        response.write(assistantLine('已生成的部分'));
        response.end(`${JSON.stringify({ error: 'generation blew up' })}\n`);
      },
    });
    const conversation = await createConversation(harness);
    const events = await collectStream(
      await post(harness, `/api/conversations/${conversation.id}/messages`, { content: '讲个故事' }),
    );
    expect(events.map((event) => event.type)).toEqual(['start', 'delta', 'error']);
    const errorEvent = events[2];
    if (errorEvent?.type !== 'error') throw new Error('expected error event');
    expect(errorEvent.error.code).toBe('UPSTREAM_ERROR');
    expect(errorEvent.error.message).toContain('generation blew up');
    expect(errorEvent.message.status).toBe('error');
    expect(errorEvent.message.content).toBe('已生成的部分');

    const detail = await getDetail(harness, conversation.id);
    expect(detail.messages[1]).toMatchObject({
      content: '已生成的部分',
      status: 'error',
      meta: { error: { code: 'UPSTREAM_ERROR' } },
    });
  });
});

describe('stopping, regeneration and concurrency', () => {
  it('persists a stopped partial reply, cancels upstream and releases the lock for the next turn', async () => {
    let calls = 0;
    let firstUpstreamClosed = false;
    const harness = await createHarness({
      onChat: (request, response) => {
        calls += 1;
        if (calls === 1) {
          response.writeHead(200, { 'content-type': 'application/x-ndjson' });
          response.write(assistantLine('第一段'));
          response.on('close', () => {
            firstUpstreamClosed = true;
          });
          // Deliberately never finish: the client must abort it.
          return;
        }
        streamNormal(response, ['继续回答']);
      },
    });
    const conversation = await createConversation(harness);
    const controller = new AbortController();
    const response = await post(
      harness,
      `/api/conversations/${conversation.id}/messages`,
      { content: '第一次问' },
      { signal: controller.signal },
    );
    const received: StreamEvent[] = [];
    try {
      for await (const event of readNdjson<StreamEvent>(response.body!)) {
        received.push(event);
        if (event.type === 'delta') {
          controller.abort();
          break;
        }
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) throw error;
    }
    expect(received.map((event) => event.type)).toEqual(['start', 'delta']);

    const stopped = await waitFor(async () => {
      const detail = await getDetail(harness, conversation.id);
      const assistant = detail.messages[detail.messages.length - 1];
      return assistant?.status === 'stopped' ? detail : null;
    });
    expect(stopped.messages[1]).toMatchObject({ status: 'stopped', content: '第一段' });
    await waitFor(async () => (firstUpstreamClosed ? true : null));

    const secondResponse = await post(
      harness,
      `/api/conversations/${conversation.id}/messages`,
      { content: '接着问' },
    );
    const secondEvents = await collectStream(secondResponse);
    expect(secondEvents[secondEvents.length - 1]?.type).toBe('done');
    const chatRequests = harness.requests.filter((request) => request.url === '/api/chat');
    expect(chatRequests).toHaveLength(2);
    const secondBody = chatRequests[1]!.body as unknown as ChatRequestBody;
    expect(secondBody.messages).toEqual([
      { role: 'user', content: '第一次问' },
      { role: 'assistant', content: '第一段' },
      { role: 'user', content: '接着问' },
    ]);
  });

  it('regenerates the last answer without duplicating the user message', async () => {
    let calls = 0;
    const harness = await createHarness({
      onChat: (_request, response) => {
        calls += 1;
        streamNormal(response, [calls === 1 ? '旧回答' : '新回答']);
      },
    });
    const conversation = await createConversation(harness);
    const firstEvents = await collectStream(
      await post(harness, `/api/conversations/${conversation.id}/messages`, { content: '问题' }),
    );
    const firstDone = firstEvents[firstEvents.length - 1];
    if (firstDone?.type !== 'done') throw new Error('expected done');
    expect(firstDone.message.content).toBe('旧回答');

    const regenerated = await collectStream(
      await post(harness, `/api/conversations/${conversation.id}/regenerate`, {}),
    );
    expect(regenerated.map((event) => event.type)).toEqual(['start', 'delta', 'done']);
    const start = regenerated[0];
    const done = regenerated[2];
    if (start?.type !== 'start' || done?.type !== 'done') throw new Error('unexpected event shape');
    expect(start.userMessage.content).toBe('问题');
    expect(done.message.content).toBe('新回答');
    expect(done.message.id).not.toBe(firstDone.message.id);
    expect(done.conversation.messageCount).toBe(2);

    const detail = await getDetail(harness, conversation.id);
    expect(detail.messages.map((message) => [message.role, message.content])).toEqual([
      ['user', '问题'],
      ['assistant', '新回答'],
    ]);
    const chatRequests = harness.requests.filter((request) => request.url === '/api/chat');
    expect(chatRequests).toHaveLength(2);
    expect((chatRequests[1]!.body as unknown as ChatRequestBody).messages).toEqual([
      { role: 'user', content: '问题' },
    ]);
  });

  it('rejects a second generation while one is active', async () => {
    const harness = await createHarness({
      onChat: async (_request, response) => {
        response.writeHead(200, { 'content-type': 'application/x-ndjson' });
        response.write(assistantLine('开始'));
        await new Promise((resolve) => setTimeout(resolve, 300));
        if (!response.destroyed) {
          response.end(
            assistantLine('', true, {
              done_reason: 'stop',
              eval_count: 1,
              eval_duration: 1_000_000_000,
            }),
          );
        }
      },
    });
    const conversation = await createConversation(harness);
    const firstResponse = await post(
      harness,
      `/api/conversations/${conversation.id}/messages`,
      { content: '慢慢回答' },
    );
    const iterator = readNdjson<StreamEvent>(firstResponse.body!);
    const start = await iterator.next();
    const delta = await iterator.next();
    expect(start.value?.type).toBe('start');
    expect(delta.value?.type).toBe('delta');

    const blocked = await post(
      harness,
      `/api/conversations/${conversation.id}/messages`,
      { content: '插队' },
    );
    expect(blocked.status).toBe(409);
    expect(((await blocked.json()) as { error: { code: string } }).error.code).toBe(
      'GENERATION_IN_PROGRESS',
    );

    let doneEvent: StreamEvent | undefined;
    for (;;) {
      const next = await iterator.next();
      if (next.done) break;
      if (next.value.type === 'done') doneEvent = next.value;
    }
    expect(doneEvent?.type).toBe('done');
  });
});

describe('context budget and request safety', () => {
  it('omits old exchanges as a unit, reports it, and rejects an overlong new message before writing', async () => {
    const harness = await createHarness({
      contextTokens: 1024,
      onChat: (_request, response) => streamNormal(response, ['好']),
    });
    const conversation = await createConversation(harness);
    const firstText = '甲'.repeat(350);
    const firstEvents = await collectStream(
      await post(harness, `/api/conversations/${conversation.id}/messages`, { content: firstText }),
    );
    expect(firstEvents[firstEvents.length - 1]?.type).toBe('done');
    const firstAssistant = firstEvents.find((event) => event.type === 'done');
    if (firstAssistant?.type !== 'done') throw new Error('expected done');
    expect(firstAssistant.message.content).toBe('好');

    const secondText = '乙'.repeat(200);
    const secondEvents = await collectStream(
      await post(harness, `/api/conversations/${conversation.id}/messages`, { content: secondText }),
    );
    const secondStart = secondEvents[0];
    if (secondStart?.type !== 'start') throw new Error('expected start');
    expect(secondStart.context.omittedMessages).toBe(2);
    expect(secondStart.context.estimatedPromptTokens).toBeLessThanOrEqual(665);
    expect(secondStart.assistantMessage.meta.omittedMessages).toBe(2);

    const chatRequests = harness.requests.filter((request) => request.url === '/api/chat');
    expect(chatRequests).toHaveLength(2);
    const secondBody = chatRequests[1]!.body as unknown as ChatRequestBody;
    expect(secondBody.messages).toEqual([{ role: 'user', content: secondText }]);
    expect(secondBody.options.num_ctx).toBe(1024);

    const before = await getDetail(harness, conversation.id);
    const overflow = await post(
      harness,
      `/api/conversations/${conversation.id}/messages`,
      { content: '丙'.repeat(600) },
    );
    expect(overflow.status).toBe(400);
    const payload = (await overflow.json()) as { error: { code: string; message: string } };
    expect(payload.error.code).toBe('CONTEXT_OVERFLOW');
    expect(payload.error.message).toContain('1024');
    const after = await getDetail(harness, conversation.id);
    expect(after.messages).toHaveLength(before.messages.length);
    expect(harness.requests.filter((request) => request.url === '/api/chat')).toHaveLength(2);
  });

  it('rejects cross-origin writes, non-JSON bodies and unknown ids', async () => {
    const harness = await createHarness();
    const badOrigin = await fetch(`${harness.url}/api/conversations`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://evil.example' },
      body: JSON.stringify({ model: QWEN }),
    });
    expect(badOrigin.status).toBe(403);
    expect(((await badOrigin.json()) as { error: { code: string } }).error.code).toBe('FORBIDDEN');

    const badType = await fetch(`${harness.url}/api/conversations`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: JSON.stringify({ model: QWEN }),
    });
    expect(badType.status).toBe(415);
    expect(((await badType.json()) as { error: { code: string } }).error.code).toBe(
      'VALIDATION_ERROR',
    );

    const created = await createConversation(harness);
    const emptyMessage = await post(
      harness,
      `/api/conversations/${created.id}/messages`,
      { content: '   ' },
    );
    expect(emptyMessage.status).toBe(400);
    expect(((await emptyMessage.json()) as { error: { code: string } }).error.code).toBe(
      'VALIDATION_ERROR',
    );

    const missing = await fetch(`${harness.url}/api/conversations/not-a-real-id`);
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as { error: { code: string } }).error.code).toBe('NOT_FOUND');
  });
});

describe('image messages', () => {
  it('sends image bytes to Ollama and keeps them in history and regeneration', async () => {
    const harness = await createHarness();
    const conversation = await createConversation(harness);
    const image = pngPayload({ width: 640, height: 480 });

    const firstEvents = await collectStream(
      await post(harness, `/api/conversations/${conversation.id}/messages`, {
        content: '图里是什么？',
        images: [image],
      }),
    );
    expect(firstEvents.map((event) => event.type)).toEqual(['start', 'delta', 'delta', 'done']);
    const start = firstEvents[0];
    if (start?.type !== 'start') throw new Error('expected start event');
    expect(start.userMessage.images).toHaveLength(1);
    expect(start.userMessage.images[0]).toMatchObject({
      mimeType: 'image/png',
      data: PNG_BASE64,
      width: 640,
      height: 480,
      name: 'pixel.png',
    });
    expect(start.userMessage.images[0]?.sizeBytes).toBe(PNG_BYTES.length);

    let chatRequests = harness.requests.filter((request) => request.url === '/api/chat');
    expect(chatRequests).toHaveLength(1);
    let body = chatRequests[0]!.body as unknown as ChatRequestBody;
    expect(body.messages).toEqual([
      { role: 'user', content: '图里是什么？', images: [PNG_BASE64] },
    ]);

    const detail = await getDetail(harness, conversation.id);
    expect(detail.messages[0]?.images).toHaveLength(1);
    expect(detail.messages[1]?.images).toEqual([]);

    await collectStream(
      await post(harness, `/api/conversations/${conversation.id}/messages`, { content: '继续' }),
    );
    chatRequests = harness.requests.filter((request) => request.url === '/api/chat');
    expect(chatRequests).toHaveLength(2);
    body = chatRequests[1]!.body as unknown as ChatRequestBody;
    expect(body.messages).toEqual([
      { role: 'user', content: '图里是什么？', images: [PNG_BASE64] },
      { role: 'assistant', content: '你好！' },
      { role: 'user', content: '继续' },
    ]);

    await collectStream(
      await post(harness, `/api/conversations/${conversation.id}/regenerate`, {}),
    );
    chatRequests = harness.requests.filter((request) => request.url === '/api/chat');
    expect(chatRequests).toHaveLength(3);
    body = chatRequests[2]!.body as unknown as ChatRequestBody;
    expect(body.messages).toEqual([
      { role: 'user', content: '图里是什么？', images: [PNG_BASE64] },
      { role: 'assistant', content: '你好！' },
      { role: 'user', content: '继续' },
    ]);
  });

  it('accepts an image-only message and derives a readable title and preview', async () => {
    const harness = await createHarness();
    const conversation = await createConversation(harness);
    const events = await collectStream(
      await post(harness, `/api/conversations/${conversation.id}/messages`, {
        content: '',
        images: [pngPayload({ width: 12, height: 12 })],
      }),
    );
    const start = events[0];
    const done = events[events.length - 1];
    if (start?.type !== 'start' || done?.type !== 'done') throw new Error('unexpected events');
    expect(start.conversation.title).toBe('图片对话');
    expect(start.userMessage.content).toBe('');
    expect(start.userMessage.images).toHaveLength(1);
    expect(start.conversation.preview).toBe('[图片]');
    expect(done.conversation.preview).toBe('你好！');
  });

  it('rejects invalid or oversized image payloads before writing or calling Ollama', async () => {
    const harness = await createHarness();
    const conversation = await createConversation(harness);
    const tooLargeData = 'A'.repeat(Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 4);
    const badCases: Array<Record<string, unknown>> = [
      { content: '', images: [] },
      { content: '图', images: [pngPayload({ mimeType: 'image/svg+xml' })] },
      { content: '图', images: [pngPayload({ data: `data:image/png;base64,${PNG_BASE64}` })] },
      { content: '图', images: [pngPayload({ data: 'not-base64!!!' })] },
      { content: '图', images: [pngPayload({ mimeType: 'image/jpeg' })] },
      { content: '图', images: [pngPayload({ width: 0 })] },
      { content: '图', images: [pngPayload({ data: tooLargeData })] },
      { content: '图', images: Array.from({ length: 5 }, () => pngPayload()) },
    ];
    for (const input of badCases) {
      const response = await post(
        harness,
        `/api/conversations/${conversation.id}/messages`,
        input,
      );
      expect(response.status).toBe(400);
      expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
        'VALIDATION_ERROR',
      );
    }
    const detail = await getDetail(harness, conversation.id);
    expect(detail.messages).toHaveLength(0);
    expect(harness.requests.filter((request) => request.url === '/api/chat')).toHaveLength(0);
  });

  it('counts image tokens against the context budget before writing', async () => {
    const harness = await createHarness({ contextTokens: 1024 });
    const conversation = await createConversation(harness);
    const response = await post(
      harness,
      `/api/conversations/${conversation.id}/messages`,
      { content: '图', images: [pngPayload({ width: 1000, height: 1000 })] },
    );
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
      'CONTEXT_OVERFLOW',
    );
    const detail = await getDetail(harness, conversation.id);
    expect(detail.messages).toHaveLength(0);
    expect(harness.requests.filter((request) => request.url === '/api/chat')).toHaveLength(0);
  });
});

describe('service restart', () => {
  it('waits for the response, schedules one restart and exposes a stable instance id', async () => {
    let restarts = 0;
    const harness = await createHarness({
      onRestart: () => {
        restarts += 1;
      },
    });
    const firstStatus = (await (await fetch(`${harness.url}/api/status`)).json()) as StatusResponse;
    const secondStatus = (await (await fetch(`${harness.url}/api/status`)).json()) as StatusResponse;
    expect(firstStatus.instanceId).toBeTruthy();
    expect(secondStatus.instanceId).toBe(firstStatus.instanceId);

    const first = await post(harness, '/api/service/restart', {});
    expect(first.status).toBe(202);
    expect(await first.json()).toEqual({ ok: true, restarting: true });
    await waitFor(async () => (restarts === 1 ? true : null));

    const second = await post(harness, '/api/service/restart', {});
    expect(second.status).toBe(202);
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(restarts).toBe(1);

    const getResponse = await fetch(`${harness.url}/api/service/restart`);
    expect(getResponse.status).toBe(404);
  });
});
