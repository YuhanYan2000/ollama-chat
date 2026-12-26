import type {
  ApiError,
  ConversationDetail,
  ConversationSummary,
  Message,
  MessageImage,
  StatusResponse,
  StreamEvent,
} from '../../shared/types';
import { readNdjson } from './ndjson';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

export class ApiRequestError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(status: number, error: ApiError) {
    super(error.message);
    this.name = 'ApiRequestError';
    this.code = error.code;
    this.status = status;
  }
}

async function readError(response: Response): Promise<ApiRequestError> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  const candidate =
    payload && typeof payload === 'object' && 'error' in payload
      ? (payload as { error?: unknown }).error
      : null;
  const error: ApiError =
    candidate && typeof candidate === 'object' && 'message' in candidate
      ? {
          code:
            'code' in candidate && typeof candidate.code === 'string'
              ? candidate.code
              : 'HTTP_ERROR',
          message:
            typeof (candidate as { message?: unknown }).message === 'string'
              ? (candidate as { message: string }).message
              : '请求失败，请稍后重试。',
        }
      : { code: 'HTTP_ERROR', message: `请求失败（HTTP ${response.status}）。` };
  return new ApiRequestError(response.status, error);
}

async function requestJson<T>(input: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(input, init);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiRequestError(0, {
      code: 'NETWORK_ERROR',
      message: '无法连接本地对话服务，请确认应用仍在运行。',
    });
  }
  if (!response.ok) throw await readError(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export function getStatus(options: { signal?: AbortSignal } = {}): Promise<StatusResponse> {
  return requestJson<StatusResponse>('/api/status', options.signal ? { signal: options.signal } : undefined);
}

export async function requestRestart(): Promise<void> {
  await requestJson<{ ok: boolean; restarting: boolean }>('/api/service/restart', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: '{}',
  });
}

export async function listConversations(): Promise<ConversationSummary[]> {
  const data = await requestJson<{ items: ConversationSummary[] }>('/api/conversations');
  return data.items;
}

export async function createConversation(model: string): Promise<ConversationSummary> {
  const data = await requestJson<{ conversation: ConversationSummary }>('/api/conversations', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ model }),
  });
  return data.conversation;
}

export function getConversation(id: string): Promise<ConversationDetail> {
  return requestJson<ConversationDetail>(`/api/conversations/${encodeURIComponent(id)}`);
}

export async function updateConversation(
  id: string,
  patch: { title?: string; model?: string },
): Promise<ConversationSummary> {
  const data = await requestJson<{ conversation: ConversationSummary }>(
    `/api/conversations/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      headers: JSON_HEADERS,
      body: JSON.stringify(patch),
    },
  );
  return data.conversation;
}

export async function deleteConversation(id: string): Promise<void> {
  await requestJson<void>(`/api/conversations/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

async function openStream(
  path: string,
  body: Record<string, unknown>,
  signal: AbortSignal,
): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiRequestError(0, {
      code: 'NETWORK_ERROR',
      message: '无法连接本地对话服务，请确认应用仍在运行。',
    });
  }
  if (!response.ok) throw await readError(response);
  if (!response.body) {
    throw new ApiRequestError(502, {
      code: 'EMPTY_STREAM',
      message: '服务没有返回可读取的回复流。',
    });
  }
  return response;
}

export async function* streamMessage(
  conversationId: string,
  content: string,
  images: MessageImage[],
  signal: AbortSignal,
): AsyncGenerator<StreamEvent, void, unknown> {
  const response = await openStream(
    `/api/conversations/${encodeURIComponent(conversationId)}/messages`,
    { content, images },
    signal,
  );
  yield* readNdjson<StreamEvent>(response.body!);
}

export async function* regenerateMessage(
  conversationId: string,
  signal: AbortSignal,
): AsyncGenerator<StreamEvent, void, unknown> {
  const response = await openStream(
    `/api/conversations/${encodeURIComponent(conversationId)}/regenerate`,
    {},
    signal,
  );
  yield* readNdjson<StreamEvent>(response.body!);
}

export function isApiError(error: unknown): error is ApiRequestError {
  return error instanceof ApiRequestError;
}

export function replaceLastMessage(messages: Message[], message: Message): void {
  const index = messages.findIndex((candidate) => candidate.id === message.id);
  if (index >= 0) messages.splice(index, 1, message);
}
