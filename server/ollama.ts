import { randomUUID } from 'node:crypto';
import type { ApiError, ModelInfo, StatusResponse } from '../shared/types';
import { AppError } from './errors';
import type { PromptMessage } from './prompt';
import { collapseWhitespace, truncateChars } from './text';

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

interface OllamaTag {
  name?: unknown;
  size?: unknown;
  modified_at?: unknown;
  details?: {
    parameter_size?: unknown;
    quantization_level?: unknown;
    family?: unknown;
  };
}

const BUNDLED_MODEL = 'qwen4:35b-a3b-q4_K_M';
const STATUS_TIMEOUT_MS = 2000;

function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function normalizeModel(tag: OllamaTag): ModelInfo {
  return {
    name: typeof tag.name === 'string' ? tag.name : '',
    sizeBytes: typeof tag.size === 'number' ? tag.size : 0,
    parameterSize: optionalString(tag.details?.parameter_size),
    quantization: optionalString(tag.details?.quantization_level),
    family: optionalString(tag.details?.family),
    modifiedAt: typeof tag.modified_at === 'string' ? tag.modified_at : '',
  };
}

export interface OllamaChatInput {
  model: string;
  messages: PromptMessage[];
  contextTokens: number;
  numPredict: number;
  signal: AbortSignal;
}

export class OllamaClient {
  readonly baseUrl: string;
  readonly instanceId = randomUUID();
  private readonly fetchImpl: FetchLike;

  constructor(baseUrl: string, fetchImpl: FetchLike = globalThis.fetch) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.fetchImpl = fetchImpl;
  }

  async getStatus(contextTokens: number): Promise<StatusResponse> {
    const signal = AbortSignal.timeout(STATUS_TIMEOUT_MS);
    try {
      const [versionResponse, tagsResponse] = await Promise.all([
        this.fetchImpl(`${this.baseUrl}/api/version`, { signal }),
        this.fetchImpl(`${this.baseUrl}/api/tags`, { signal }),
      ]);
      if (!versionResponse.ok) throw new Error(`version HTTP ${versionResponse.status}`);
      if (!tagsResponse.ok) throw new Error(`tags HTTP ${tagsResponse.status}`);
      const versionJson = (await versionResponse.json()) as { version?: unknown };
      const tagsJson = (await tagsResponse.json()) as { models?: unknown };
      const rawModels = Array.isArray(tagsJson.models) ? (tagsJson.models as OllamaTag[]) : [];
      const models = rawModels.map(normalizeModel).filter((model) => model.name.length > 0);
      models.sort((a, b) => {
        const diff = Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt);
        return Number.isFinite(diff) && diff !== 0 ? diff : a.name.localeCompare(b.name);
      });
      const preferredModel =
        models.find((model) => model.name === BUNDLED_MODEL)?.name ?? models[0]?.name ?? null;
      return {
        ollamaReachable: true,
        ollamaVersion: optionalString(versionJson.version),
        models,
        preferredModel,
        contextTokens,
        instanceId: this.instanceId,
      };
    } catch {
      return {
        ollamaReachable: false,
        ollamaVersion: null,
        models: [],
        preferredModel: null,
        contextTokens,
        instanceId: this.instanceId,
        error: {
          code: 'OLLAMA_OFFLINE',
          message: '无法连接本地 Ollama，请确认它已启动。',
        },
      };
    }
  }

  async openChat(input: OllamaChatInput): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: input.model,
          messages: input.messages.map((message) => ({
            role: message.role,
            content: message.content,
            ...(message.images && message.images.length > 0
              ? { images: message.images.map((image) => image.data) }
              : {}),
          })),
          stream: true,
          think: false,
          options: {
            num_ctx: input.contextTokens,
            num_predict: input.numPredict,
          },
        }),
        signal: input.signal,
      });
    } catch (error) {
      if (isAbortError(error) || input.signal.aborted) throw error;
      throw new AppError('OLLAMA_OFFLINE', 503, '无法连接本地 Ollama，请确认它已启动。');
    }

    if (!response.ok) {
      let detail = '';
      try {
        detail = collapseWhitespace(await response.text());
      } catch {
        detail = '';
      }
      if (detail) {
        try {
          const parsed = JSON.parse(detail) as { error?: unknown; message?: unknown };
          const upstream = optionalString(parsed.error) ?? optionalString(parsed.message);
          if (upstream) detail = upstream;
        } catch {
          // Keep the plain response body as a fallback.
        }
      }
      detail = truncateChars(detail, 240);
      if (response.status === 404) {
        throw new AppError(
          'MODEL_NOT_FOUND',
          404,
          `找不到模型「${input.model}」。它可能已被移除，请换一个本地模型。`,
        );
      }
      throw new AppError(
        'UPSTREAM_ERROR',
        502,
        `Ollama 返回错误（HTTP ${response.status}）${detail ? `：${detail}` : '。'}`,
      );
    }

    if (!response.body) {
      throw new AppError('UPSTREAM_ERROR', 502, 'Ollama 没有返回可读取的回复流。');
    }
    return response;
  }
}

export function isAbortError(error: unknown): boolean {
  return (
    error instanceof DOMException && error.name === 'AbortError'
  ) || (error instanceof Error && error.name === 'AbortError');
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof AppError) return { code: error.code, message: error.message };
  return { code: 'INTERNAL_ERROR', message: '服务器内部错误，请稍后重试。' };
}
