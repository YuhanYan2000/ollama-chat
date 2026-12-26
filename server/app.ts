import { existsSync, mkdirSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import type {
  ApiError,
  ConversationSummary,
  Message,
  MessageImage,
  MessageMeta,
  MessageStatus,
  StartEvent,
  StreamEvent,
} from '../shared/types';
import { MAX_MESSAGE_BODY_BYTES } from '../shared/images';
import type { AppConfig } from './config';
import { ChatDatabase } from './db';
import { AppError, isAppError } from './errors';
import { parseMessageImages } from './images';
import { OllamaClient, isAbortError, type FetchLike } from './ollama';
import { restartChatService } from './restart';
import {
  buildPrompt,
  outputBudgetFor,
  type PromptCandidate,
  type PromptSelection,
} from './prompt';
import { collapseWhitespace, truncateChars } from './text';

export interface BuildAppOptions {
  config: AppConfig;
  fetchImpl?: FetchLike;
  onRestart?: () => void | Promise<void>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validation(message: string): AppError {
  return new AppError('VALIDATION_ERROR', 400, message);
}

function notFound(message = '对话不存在或已被删除。'): AppError {
  return new AppError('NOT_FOUND', 404, message);
}

function parseMessageBody(body: unknown): { content: string; images: MessageImage[] } {
  if (!isRecord(body)) throw validation('请求格式不正确。');
  if (body.content !== undefined && typeof body.content !== 'string') {
    throw validation('消息文字格式不正确。');
  }
  const content = typeof body.content === 'string' ? body.content.trim() : '';
  if (content.length > 500_000) throw validation('消息过长，请缩短后再发送。');
  const images = parseMessageImages(body.images);
  if (!content && images.length === 0) throw validation('请输入消息或添加图片。');
  return { content, images };
}

function parseCreateBody(body: unknown): { model: string } {
  if (!isRecord(body) || typeof body.model !== 'string' || !body.model.trim()) {
    throw validation('请选择一个本地模型。');
  }
  return { model: body.model.trim().slice(0, 200) };
}

function parsePatchBody(body: unknown): { title?: string; model?: string } {
  if (!isRecord(body)) throw validation('请求格式不正确。');
  const patch: { title?: string; model?: string } = {};
  if (body.title !== undefined) {
    if (typeof body.title !== 'string') throw validation('标题必须是文字。');
    const title = collapseWhitespace(body.title);
    if (!title) throw validation('标题不能为空。');
    if (Array.from(title).length > 80) throw validation('标题最多 80 个字符。');
    patch.title = title;
  }
  if (body.model !== undefined) {
    if (typeof body.model !== 'string' || !body.model.trim()) {
      throw validation('请选择一个本地模型。');
    }
    patch.model = body.model.trim().slice(0, 200);
  }
  if (patch.title === undefined && patch.model === undefined) {
    throw validation('没有需要修改的内容。');
  }
  return patch;
}

function parseConversationId(params: unknown): string {
  if (!isRecord(params) || typeof params.id !== 'string' || !params.id) throw notFound();
  return params.id;
}

function beginNdjson(reply: FastifyReply): (event: StreamEvent) => void {
  reply.hijack();
  reply.raw.writeHead(200, {
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Content-Type-Options': 'nosniff',
  });
  return (event: StreamEvent) => {
    if (reply.raw.destroyed || reply.raw.writableEnded) return;
    try {
      reply.raw.write(`${JSON.stringify(event)}\n`);
    } catch {
      // The close handler will observe a dead socket and abort generation.
    }
  };
}

function endQuietly(raw: ServerResponse): void {
  if (!raw.destroyed && !raw.writableEnded) {
    try {
      raw.end();
    } catch {
      // Socket already gone.
    }
  }
}

function numberValue(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function metricsFromFinal(chunk: Record<string, unknown>): MessageMeta {
  const meta: MessageMeta = {};
  const total = numberValue(chunk.total_duration);
  const load = numberValue(chunk.load_duration);
  const evalCount = numberValue(chunk.eval_count);
  const promptCount = numberValue(chunk.prompt_eval_count);
  const promptCached = numberValue(chunk.prompt_eval_cached_count);
  const evalDuration = numberValue(chunk.eval_duration);
  if (total !== undefined) meta.durationMs = Math.round(total / 1_000_000);
  if (load !== undefined) meta.loadDurationMs = Math.round(load / 1_000_000);
  if (evalCount !== undefined) meta.evalCount = evalCount;
  if (promptCount !== undefined) meta.promptEvalCount = promptCount;
  if (promptCached !== undefined) meta.promptEvalCachedCount = promptCached;
  if (evalDuration !== undefined) meta.evalDurationMs = Math.round(evalDuration / 1_000_000);
  if (evalCount !== undefined && evalDuration !== undefined && evalDuration > 0) {
    meta.tokensPerSecond = Math.round((evalCount / (evalDuration / 1_000_000_000)) * 10) / 10;
  }
  if (typeof chunk.done_reason === 'string') meta.doneReason = chunk.done_reason;
  return meta;
}

function errorFromException(error: unknown): ApiError {
  if (isAppError(error)) return { code: error.code, message: error.message };
  if (isAbortError(error)) {
    return { code: 'UPSTREAM_ERROR', message: '回复已中断，请重试。' };
  }
  return { code: 'UPSTREAM_ERROR', message: '与 Ollama 的连接中断，请重试。' };
}

function isLoopbackHostname(hostname: string): boolean {
  return ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(hostname.toLowerCase());
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const { config } = options;
  mkdirSync(config.dataDir, { recursive: true });
  const db = new ChatDatabase(config.dbPath);
  const ollama = new OllamaClient(config.ollamaUrl, options.fetchImpl ?? globalThis.fetch);
  const app = Fastify({ logger: false, bodyLimit: 1024 * 1024 });
  let activeGeneration: AbortController | null = null;
  let restartScheduled = false;

  app.addHook('onClose', async () => {
    db.close();
  });

  app.addHook('onRequest', async (request) => {
    if (!isLoopbackHostname(request.hostname)) {
      throw new AppError('FORBIDDEN', 403, '只允许从本机访问。');
    }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      const origin = request.headers.origin;
      if (origin) {
        let originHost = '';
        try {
          originHost = new URL(origin).host.toLowerCase();
        } catch {
          originHost = '';
        }
        const requestHost = (request.headers.host ?? '').toLowerCase();
        if (!originHost || originHost !== requestHost) {
          throw new AppError('FORBIDDEN', 403, '请求来源不受信任。');
        }
      }
      if (request.method === 'POST' || request.method === 'PATCH') {
        const contentType = (request.headers['content-type'] ?? '').toLowerCase();
        if (!contentType.startsWith('application/json')) {
          throw new AppError('VALIDATION_ERROR', 415, '请求必须使用 application/json。');
        }
      }
    }
  });

  app.addHook('onSend', async (_request, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('X-Frame-Options', 'DENY');
    reply.header(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    );
    return payload;
  });

  app.setErrorHandler((error: unknown, _request, reply) => {
    if (isAppError(error)) {
      return reply.status(error.statusCode).send({ error: { code: error.code, message: error.message } });
    }
    const rawStatus =
      error && typeof error === 'object' && 'statusCode' in error
        ? (error as { statusCode?: unknown }).statusCode
        : undefined;
    const statusCode = typeof rawStatus === 'number' ? rawStatus : 500;
    if (statusCode === 413) {
      return reply.status(413).send({
        error: { code: 'VALIDATION_ERROR', message: '请求内容过大。' },
      });
    }
    if (statusCode >= 400 && statusCode < 500) {
      return reply.status(statusCode).send({
        error: { code: 'VALIDATION_ERROR', message: '请求格式不正确。' },
      });
    }
    console.error('[ollama-chat] request failed:', error);
    return reply.status(500).send({
      error: { code: 'INTERNAL_ERROR', message: '服务器内部错误，请稍后重试。' },
    });
  });

  app.setNotFoundHandler((_request, reply) => {
    return reply.status(404).send({
      error: { code: 'NOT_FOUND', message: '页面或接口不存在。' },
    });
  });

  app.get('/api/status', async () => {
    return ollama.getStatus(config.contextTokens);
  });

  app.post('/api/service/restart', async (_request, reply) => {
    if (!restartScheduled) {
      restartScheduled = true;
      reply.header('Connection', 'close');
      reply.raw.once('finish', () => {
        setTimeout(() => {
          void Promise.resolve()
            .then(() => (options.onRestart ?? restartChatService)())
            .catch((error: unknown) => {
              restartScheduled = false;
              console.error('[ollama-chat] restart failed:', error);
            });
        }, 100);
      });
    }
    return reply.code(202).send({ ok: true, restarting: true });
  });

  app.get('/api/conversations', async () => {
    return { items: db.listConversations() };
  });

  app.post('/api/conversations', async (request, reply) => {
    const { model } = parseCreateBody(request.body);
    const conversation = db.createConversation(model);
    return reply.status(201).send({ conversation });
  });

  app.get('/api/conversations/:id', async (request) => {
    const id = parseConversationId(request.params);
    const detail = db.getConversation(id);
    if (!detail) throw notFound();
    return detail;
  });

  app.patch('/api/conversations/:id', async (request) => {
    const id = parseConversationId(request.params);
    const patch = parsePatchBody(request.body);
    const conversation = db.updateConversation(id, patch);
    if (!conversation) throw notFound();
    return { conversation };
  });

  app.delete('/api/conversations/:id', async (request, reply) => {
    const id = parseConversationId(request.params);
    if (!db.deleteConversation(id)) throw notFound();
    return reply.status(204).send();
  });

  async function streamGeneration(
    reply: FastifyReply,
    conversationId: string,
    mode: 'send' | 'regenerate',
    content?: string,
    images: MessageImage[] = [],
  ): Promise<void> {
    if (activeGeneration) {
      throw new AppError('GENERATION_IN_PROGRESS', 409, '另一个回复正在生成，请稍候。');
    }

    const controller = new AbortController();
    activeGeneration = controller;
    let assistant: Message | null = null;
    let writeEvent: ((event: StreamEvent) => void) | null = null;
    let streamingStarted = false;
    let completed = false;
    let clientClosed = false;
    let contentSoFar = '';
    let baseMeta: MessageMeta = {};
    let metrics: MessageMeta = {};
    let lastPersistedAt = 0;

    try {
      const detail = db.getConversation(conversationId);
      if (!detail) throw notFound();

      let selection: PromptSelection;
      let userMessage: Message;

      if (mode === 'send') {
        const candidateMessages: PromptCandidate[] = detail.messages.map((message) => ({
          role: message.role,
          content: message.content,
          status: message.status,
          images: message.images,
        }));
        candidateMessages.push({
          role: 'user',
          content: content ?? '',
          status: 'complete',
          images,
        });
        selection = buildPrompt(candidateMessages, config.contextTokens);

        const appended = db.appendUserMessage(conversationId, content ?? '', images);
        userMessage = appended.message;
        baseMeta = {
          model: appended.conversation.model,
          contextTokens: config.contextTokens,
          estimatedPromptTokens: selection.estimatedPromptTokens,
          omittedMessages: selection.omittedMessages,
        };
        assistant = db.createAssistantMessage(conversationId, baseMeta);
      } else {
        const last = detail.messages[detail.messages.length - 1];
        if (!last || last.role !== 'assistant') {
          throw validation('只能重新生成最后一条助手回复。');
        }
        const before = detail.messages.slice(0, -1);
        const preceding = before[before.length - 1];
        if (!preceding || preceding.role !== 'user') {
          throw validation('没有可以重新生成的用户消息。');
        }
        const candidateMessages: PromptCandidate[] = before.map((message) => ({
          role: message.role,
          content: message.content,
          status: message.status,
          images: message.images,
        }));
        selection = buildPrompt(candidateMessages, config.contextTokens);
        if (!db.deleteLastAssistant(conversationId)) {
          throw new AppError('GENERATION_IN_PROGRESS', 409, '对话发生了变化，请刷新后重试。');
        }
        userMessage = preceding;
        baseMeta = {
          model: detail.conversation.model,
          contextTokens: config.contextTokens,
          estimatedPromptTokens: selection.estimatedPromptTokens,
          omittedMessages: selection.omittedMessages,
        };
        assistant = db.createAssistantMessage(conversationId, baseMeta);
      }

      const conversationAfterStart = db.getConversation(conversationId)?.conversation;
      if (!conversationAfterStart) throw notFound();

      const startEvent: StartEvent = {
        type: 'start',
        conversation: conversationAfterStart,
        userMessage,
        assistantMessage: assistant,
        context: {
          contextTokens: config.contextTokens,
          estimatedPromptTokens: selection.estimatedPromptTokens,
          omittedMessages: selection.omittedMessages,
        },
      };

      writeEvent = beginNdjson(reply);
      streamingStarted = true;
      reply.raw.on('close', () => {
        if (!completed) {
          clientClosed = true;
          controller.abort();
        }
      });
      writeEvent(startEvent);

      if (reply.raw.destroyed || reply.raw.writableEnded) {
        clientClosed = true;
        controller.abort();
        throw new DOMException('Client closed the stream', 'AbortError');
      }

      const numPredict = outputBudgetFor(config.contextTokens, selection.estimatedPromptTokens);
      let response: Response;
      try {
        response = await ollama.openChat({
          model: conversationAfterStart.model,
          messages: selection.messages,
          contextTokens: config.contextTokens,
          numPredict,
          signal: controller.signal,
        });
      } catch (error) {
        if (isAbortError(error) || controller.signal.aborted) throw error;
        throw error;
      }

      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let sawDone = false;

      const handleLine = (rawLine: string): void => {
        const line = rawLine.trim();
        if (!line) return;
        let chunk: unknown;
        try {
          chunk = JSON.parse(line);
        } catch {
          throw new AppError('UPSTREAM_ERROR', 502, 'Ollama 返回了无法解析的数据。');
        }
        if (!isRecord(chunk)) return;
        if (chunk.error !== undefined) {
          const upstreamMessage = typeof chunk.error === 'string' ? chunk.error : '未知错误';
          throw new AppError(
            'UPSTREAM_ERROR',
            502,
            `Ollama 生成失败：${truncateChars(collapseWhitespace(upstreamMessage), 200)}`,
          );
        }
        const message = isRecord(chunk.message) ? chunk.message : undefined;
        const text = typeof message?.content === 'string' ? message.content : '';
        if (text) {
          contentSoFar += text;
          writeEvent?.({
            type: 'delta',
            messageId: assistant!.id,
            text,
          });
          const now = Date.now();
          if (now - lastPersistedAt >= 300) {
            lastPersistedAt = now;
            db.updateAssistantPartial(assistant!.id, contentSoFar);
          }
        }
        if (chunk.done === true) {
          sawDone = true;
          metrics = { ...metrics, ...metricsFromFinal(chunk) };
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newlineIndex = buffer.indexOf('\n');
        while (newlineIndex >= 0) {
          handleLine(buffer.slice(0, newlineIndex));
          buffer = buffer.slice(newlineIndex + 1);
          newlineIndex = buffer.indexOf('\n');
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) handleLine(buffer);

      if (!sawDone) {
        throw new AppError('UPSTREAM_ERROR', 502, 'Ollama 的回复流意外结束了，请重试。');
      }

      const finished = db.finishAssistantMessage(assistant.id, {
        content: contentSoFar,
        status: 'complete',
        meta: { ...baseMeta, ...metrics },
      });
      writeEvent({
        type: 'done',
        message: finished.message,
        conversation: finished.conversation,
      });
      completed = true;
      endQuietly(reply.raw);
    } catch (error) {
      if (!streamingStarted) throw error;

      const stopped = clientClosed || controller.signal.aborted;
      const status: MessageStatus = stopped ? 'stopped' : 'error';
      const apiError = stopped ? undefined : errorFromException(error);
      if (!stopped) {
        console.error('[ollama-chat] generation failed:', error);
      }

      if (assistant) {
        try {
          const finished = db.finishAssistantMessage(assistant.id, {
            content: contentSoFar,
            status,
            meta: {
              ...baseMeta,
              ...metrics,
              ...(apiError ? { error: apiError } : {}),
            },
          });
          if (!stopped && !reply.raw.destroyed && writeEvent) {
            writeEvent({
              type: 'error',
              message: finished.message,
              conversation: finished.conversation,
              error: apiError!,
            });
          }
        } catch (persistError) {
          console.error('[ollama-chat] failed to persist interrupted reply:', persistError);
        }
      }
      completed = true;
      endQuietly(reply.raw);
    } finally {
      if (activeGeneration === controller) activeGeneration = null;
    }
  }

  app.post(
    '/api/conversations/:id/messages',
    { bodyLimit: MAX_MESSAGE_BODY_BYTES },
    async (request, reply) => {
      const id = parseConversationId(request.params);
      const { content, images } = parseMessageBody(request.body);
      await streamGeneration(reply, id, 'send', content, images);
      return reply;
    },
  );

  app.post('/api/conversations/:id/regenerate', async (request, reply) => {
    const id = parseConversationId(request.params);
    await streamGeneration(reply, id, 'regenerate');
    return reply;
  });

  if (existsSync(config.distDir)) {
    await app.register(fastifyStatic, {
      root: config.distDir,
      prefix: '/',
      cacheControl: false,
      setHeaders(reply, filePath) {
        const normalized = filePath.replace(/\\/g, '/');
        const baseName = normalized.slice(normalized.lastIndexOf('/') + 1);
        if (baseName === 'index.html') {
          reply.header('Cache-Control', 'no-cache, no-store, must-revalidate');
        } else if (normalized.includes('/assets/')) {
          // Vite emits content-hashed file names for these files.
          reply.header('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
          reply.header('Cache-Control', 'public, max-age=3600');
        }
      },
    });
  }

  return app;
}

export type { ConversationSummary };
