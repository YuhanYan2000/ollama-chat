export type Role = 'user' | 'assistant';

export type MessageStatus = 'complete' | 'streaming' | 'stopped' | 'error' | 'interrupted';

export type ImageMimeType = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';

export interface MessageImage {
  mimeType: ImageMimeType;
  /** Canonical base64 without the data: URL prefix. */
  data: string;
  width: number;
  height: number;
  /** Decoded byte size. Always recomputed by the server on input. */
  sizeBytes: number;
  name?: string;
}

export interface MessageMeta {
  model?: string;
  durationMs?: number;
  loadDurationMs?: number;
  evalCount?: number;
  promptEvalCount?: number;
  promptEvalCachedCount?: number;
  evalDurationMs?: number;
  tokensPerSecond?: number;
  doneReason?: string;
  contextTokens?: number;
  estimatedPromptTokens?: number;
  omittedMessages?: number;
  error?: ApiError;
}

export interface Message {
  id: number;
  conversationId: string;
  role: Role;
  content: string;
  status: MessageStatus;
  meta: MessageMeta;
  images: MessageImage[];
  createdAt: string;
}

export interface ConversationSummary {
  id: string;
  title: string;
  model: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
  preview: string;
}

export interface ConversationDetail {
  conversation: ConversationSummary;
  messages: Message[];
}

export interface ModelInfo {
  name: string;
  sizeBytes: number;
  parameterSize: string | null;
  quantization: string | null;
  family: string | null;
  modifiedAt: string;
}

export interface ApiError {
  code: string;
  message: string;
}

export interface StatusResponse {
  /** Changes whenever the local chat service process restarts. */
  instanceId: string;
  ollamaReachable: boolean;
  ollamaVersion: string | null;
  models: ModelInfo[];
  preferredModel: string | null;
  contextTokens: number;
  error?: ApiError;
}

export interface StreamContext {
  contextTokens: number;
  estimatedPromptTokens: number;
  omittedMessages: number;
}

export interface StartEvent {
  type: 'start';
  conversation: ConversationSummary;
  userMessage: Message;
  assistantMessage: Message;
  context: StreamContext;
}

export interface DeltaEvent {
  type: 'delta';
  messageId: number;
  text: string;
}

export interface DoneEvent {
  type: 'done';
  message: Message;
  conversation: ConversationSummary;
}

export interface ErrorEvent {
  type: 'error';
  message: Message;
  conversation: ConversationSummary;
  error: ApiError;
}

export type StreamEvent = StartEvent | DeltaEvent | DoneEvent | ErrorEvent;
