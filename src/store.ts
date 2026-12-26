import { computed, reactive } from 'vue';
import type {
  ApiError,
  ConversationDetail,
  ConversationSummary,
  DoneEvent,
  ErrorEvent,
  Message,
  MessageImage,
  StartEvent,
  StatusResponse,
  StreamEvent,
} from '../shared/types';
import {
  MAX_IMAGES_PER_MESSAGE,
  MAX_IMAGES_TOTAL_BYTES,
  MAX_IMAGE_BYTES,
} from '../shared/images';
import * as api from './lib/api';
import { friendlyError } from './lib/format';
import { fileToMessageImage } from './lib/images';

export type Theme = 'light' | 'dark';
export type Palette = 'blue' | 'ember' | 'lake' | 'iris';

export interface PaletteOption {
  id: Palette;
  name: string;
  light: string;
  dark: string;
}

export const PALETTES: PaletteOption[] = [
  { id: 'blue', name: '澄蓝', light: '#3666FA', dark: '#7E9EFF' },
  { id: 'ember', name: '余烬', light: '#BC4927', dark: '#FF906B' },
  { id: 'lake', name: '松石', light: '#00766E', dark: '#54D6BE' },
  { id: 'iris', name: '鸢尾', light: '#604BC6', dark: '#AC9BFF' },
];

function isPalette(value: string | null): value is Palette {
  return PALETTES.some((palette) => palette.id === value);
}

interface Toast {
  id: number;
  message: string;
  kind: 'error' | 'info';
}

interface ConfirmDialog {
  title: string;
  message: string;
  confirmLabel: string;
}

interface ChatState {
  ready: boolean;
  status: StatusResponse | null;
  statusLoading: boolean;
  statusError: string | null;
  conversations: ConversationSummary[];
  listLoading: boolean;
  listError: string | null;
  activeId: string | null;
  active: ConversationDetail | null;
  conversationLoading: boolean;
  draftModel: string;
  input: string;
  pendingImages: MessageImage[];
  imagesLoading: boolean;
  streaming: boolean;
  stopping: boolean;
  composerError: string | null;
  restarting: boolean;
  theme: Theme;
  palette: Palette;
  sidebarOpen: boolean;
  editingId: string | null;
  editSource: 'header' | 'sidebar' | null;
  editText: string;
  toast: Toast | null;
  confirm: ConfirmDialog | null;
}

const LAST_MODEL_KEY = 'ollama-chat:last-model';
const THEME_KEY = 'ollama-chat:relay-theme';
const PALETTE_KEY = 'ollama-chat:relay-palette';
const DEFAULT_TITLE = '新对话';

export const chat = reactive<ChatState>({
  ready: false,
  status: null,
  statusLoading: false,
  statusError: null,
  conversations: [],
  listLoading: false,
  listError: null,
  activeId: null,
  active: null,
  conversationLoading: false,
  draftModel: '',
  input: '',
  pendingImages: [],
  imagesLoading: false,
  streaming: false,
  stopping: false,
  composerError: null,
  restarting: false,
  theme: 'light',
  palette: 'blue',
  sidebarOpen: false,
  editingId: null,
  editSource: null,
  editText: '',
  toast: null,
  confirm: null,
});

export const currentModel = computed(
  () => chat.active?.conversation.model ?? chat.draftModel,
);

let initialized = false;
let activeController: AbortController | null = null;
let pendingConfirm: (() => Promise<void>) | null = null;
let toastTimer: ReturnType<typeof setTimeout> | undefined;
let rafId = 0;
const pendingDeltas = new Map<number, string>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode or storage full: the app still works for this session.
  }
}

function preferredTheme(): Theme {
  const saved = readStorage(THEME_KEY);
  if (saved === 'light' || saved === 'dark') return saved;
  return 'light';
}

function paintTheme(): void {
  const root = document.documentElement;
  root.dataset.design = 'relay';
  root.dataset.theme = chat.theme;
  root.dataset.palette = chat.palette;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', chat.theme === 'dark' ? '#191A1C' : '#FCFCFB');
}

export function initTheme(): void {
  chat.theme = preferredTheme();
  const savedPalette = readStorage(PALETTE_KEY);
  chat.palette = isPalette(savedPalette) ? savedPalette : 'blue';
  paintTheme();
}

export function toggleTheme(): void {
  chat.theme = chat.theme === 'dark' ? 'light' : 'dark';
  writeStorage(THEME_KEY, chat.theme);
  paintTheme();
}

export function setPalette(palette: Palette): void {
  if (!isPalette(palette)) return;
  chat.palette = palette;
  writeStorage(PALETTE_KEY, palette);
  paintTheme();
}

function readLastModel(): string {
  return readStorage(LAST_MODEL_KEY) ?? '';
}

function rememberModel(name: string): void {
  if (name) writeStorage(LAST_MODEL_KEY, name);
}

function chooseDraftModel(status: StatusResponse): void {
  const names = new Set(status.models.map((model) => model.name));
  if (names.has(chat.draftModel)) return;
  const last = readLastModel();
  if (last && names.has(last)) {
    chat.draftModel = last;
    return;
  }
  chat.draftModel =
    status.preferredModel && names.has(status.preferredModel)
      ? status.preferredModel
      : (status.models[0]?.name ?? '');
}

export async function refreshStatus(silent = false): Promise<void> {
  if (!silent) chat.statusLoading = true;
  try {
    const status = await api.getStatus();
    chat.status = status;
    chat.statusError = null;
    chooseDraftModel(status);
  } catch (error) {
    chat.statusError = friendlyError(error);
  } finally {
    chat.statusLoading = false;
  }
}

export async function refreshConversations(): Promise<void> {
  chat.listLoading = true;
  try {
    chat.conversations = await api.listConversations();
    chat.listError = null;
  } catch (error) {
    chat.listError = friendlyError(error);
  } finally {
    chat.listLoading = false;
  }
}

export async function restartService(): Promise<void> {
  if (chat.restarting) return;
  const previousInstanceId = chat.status?.instanceId;
  chat.restarting = true;
  chat.composerError = null;
  try {
    await api.requestRestart();
  } catch (error) {
    chat.restarting = false;
    if (api.isApiError(error) && error.status === 404) {
      notify('当前服务还不支持一键重启，请关闭窗口后重新打开 Ollama-Chat.exe。', 'error');
    } else {
      notify(`重启服务失败：${friendlyError(error)}`, 'error');
    }
    return;
  }

  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    try {
      const status = await api.getStatus({ signal: AbortSignal.timeout(1200) });
      if (status.instanceId && status.instanceId !== previousInstanceId) {
        window.location.reload();
        return;
      }
    } catch {
      // The old process is exiting or the successor is still booting.
    }
    await sleep(250);
  }
  chat.restarting = false;
  await refreshStatus(true);
  notify('服务没有在预期时间内恢复。请重新打开 Ollama-Chat.exe。', 'error');
}

export function isModelAvailable(name: string): boolean {
  return Boolean(name && chat.status?.models.some((model) => model.name === name));
}

function applySummary(summary: ConversationSummary): void {
  const index = chat.conversations.findIndex((item) => item.id === summary.id);
  if (index >= 0) chat.conversations.splice(index, 1, summary);
  else chat.conversations.push(summary);
  chat.conversations.sort((a, b) => {
    const diff = Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
    return Number.isFinite(diff) && diff !== 0 ? diff : b.id.localeCompare(a.id);
  });
  if (chat.active?.conversation.id === summary.id) {
    chat.active.conversation = summary;
  }
}

function replaceHash(hash: string): void {
  if (location.hash !== hash) history.replaceState(null, '', hash);
}

function conversationHash(id: string): string {
  return `#/c/${encodeURIComponent(id)}`;
}

function conversationFromHash(): string | null {
  const match = /^#\/c\/(.+)$/.exec(location.hash);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

function startNewInternal(): void {
  chat.activeId = null;
  chat.active = null;
  chat.conversationLoading = false;
  chat.composerError = null;
  chat.pendingImages = [];
  chat.imagesLoading = false;
  chat.sidebarOpen = false;
}

async function openConversation(id: string): Promise<boolean> {
  if (chat.streaming) return false;
  if (chat.activeId === id && chat.active) {
    chat.sidebarOpen = false;
    return true;
  }
  chat.conversationLoading = true;
  chat.composerError = null;
  try {
    const detail = await api.getConversation(id);
    chat.activeId = id;
    chat.active = detail;
    applySummary(detail.conversation);
    chat.sidebarOpen = false;
    return true;
  } catch (error) {
    if (api.isApiError(error) && error.status === 404) {
      chat.conversations = chat.conversations.filter((item) => item.id !== id);
      notify('这段对话不存在或已被删除。', 'error');
      replaceHash('#/new');
      startNewInternal();
      return false;
    }
    notify(friendlyError(error), 'error');
    return false;
  } finally {
    chat.conversationLoading = false;
  }
}

async function syncFromHash(): Promise<void> {
  if (!chat.ready) return;
  if (chat.streaming) {
    replaceHash(chat.activeId ? conversationHash(chat.activeId) : '#/new');
    return;
  }

  const id = conversationFromHash();
  if (id) {
    const known = chat.conversations.some((item) => item.id === id);
    if (known || !chat.conversations.length) {
      const opened = await openConversation(id);
      if (!opened && location.hash !== '#/new') {
        replaceHash('#/new');
        startNewInternal();
      }
      return;
    }
    // The list may simply be stale or not loaded yet; try the requested id first.
    const opened = await openConversation(id);
    if (!opened && location.hash !== '#/new') {
      if (chat.conversations.length > 0) {
        const latest = chat.conversations[0]!;
        replaceHash(conversationHash(latest.id));
        await openConversation(latest.id);
      } else {
        replaceHash('#/new');
        startNewInternal();
      }
    }
    return;
  }

  if (location.hash === '#/new') {
    startNewInternal();
    return;
  }

  if (chat.conversations.length > 0) {
    const latest = chat.conversations[0]!;
    replaceHash(conversationHash(latest.id));
    await openConversation(latest.id);
  } else {
    replaceHash('#/new');
    startNewInternal();
  }
}

export async function initialize(): Promise<void> {
  if (initialized) return;
  initialized = true;
  initTheme();
  await Promise.all([refreshStatus(), refreshConversations()]);
  window.addEventListener('hashchange', () => {
    void syncFromHash();
  });
  chat.ready = true;
  await syncFromHash();
}

export function selectConversation(id: string): void {
  if (chat.streaming) return;
  chat.sidebarOpen = false;
  if (chat.activeId === id && chat.active) return;
  const hash = conversationHash(id);
  if (location.hash === hash) void openConversation(id);
  else location.hash = hash;
}

export function newConversation(): void {
  if (chat.streaming) return;
  chat.sidebarOpen = false;
  if (location.hash === '#/new') startNewInternal();
  else location.hash = '#/new';
  chat.composerError = null;
}

export function setInput(value: string): void {
  chat.input = value;
}

export function useSuggestion(text: string): void {
  chat.input = text;
  chat.composerError = null;
  document.getElementById('composer-input')?.focus();
}

export function clearComposerError(): void {
  chat.composerError = null;
}

export async function addPendingImages(files: File[]): Promise<void> {
  if (chat.streaming || chat.imagesLoading || files.length === 0) return;
  if (!chat.status?.ollamaReachable) {
    chat.composerError = 'Ollama 未连接。启动本地 Ollama 后再添加图片。';
    return;
  }
  chat.imagesLoading = true;
  let errorMessage: string | null = null;
  let acceptedCount = 0;
  try {
    let totalBytes = chat.pendingImages.reduce((sum, image) => sum + image.sizeBytes, 0);
    for (const file of files) {
      if (chat.pendingImages.length >= MAX_IMAGES_PER_MESSAGE) {
        errorMessage = `每条消息最多添加 ${MAX_IMAGES_PER_MESSAGE} 张图片。`;
        break;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        errorMessage = '单张图片不能超过 8 MB。';
        continue;
      }
      if (totalBytes + file.size > MAX_IMAGES_TOTAL_BYTES) {
        errorMessage = '图片附件总大小不能超过 20 MB。';
        continue;
      }
      try {
        const image = await fileToMessageImage(file);
        if (chat.pendingImages.length >= MAX_IMAGES_PER_MESSAGE) {
          errorMessage = `每条消息最多添加 ${MAX_IMAGES_PER_MESSAGE} 张图片。`;
          break;
        }
        if (totalBytes + image.sizeBytes > MAX_IMAGES_TOTAL_BYTES) {
          errorMessage = '图片附件总大小不能超过 20 MB。';
          continue;
        }
        chat.pendingImages.push(image);
        totalBytes += image.sizeBytes;
        acceptedCount += 1;
      } catch (error) {
        errorMessage = friendlyError(error);
      }
    }
  } finally {
    chat.imagesLoading = false;
  }
  if (errorMessage) chat.composerError = errorMessage;
  else if (acceptedCount > 0) chat.composerError = null;
}

export function removePendingImage(index: number): void {
  if (chat.streaming) return;
  if (index >= 0 && index < chat.pendingImages.length) {
    chat.pendingImages.splice(index, 1);
    chat.composerError = null;
  }
}

export async function setModel(name: string): Promise<void> {
  if (chat.streaming || !name) return;
  rememberModel(name);
  if (!chat.active) {
    chat.draftModel = name;
    return;
  }
  const id = chat.active.conversation.id;
  if (chat.active.conversation.model === name) return;
  try {
    const updated = await api.updateConversation(id, { model: name });
    applySummary(updated);
  } catch (error) {
    notify(friendlyError(error), 'error');
  }
}

export function beginRename(id: string, source: 'header' | 'sidebar'): void {
  if (chat.streaming) return;
  const summary = chat.conversations.find((item) => item.id === id);
  if (!summary) return;
  chat.editingId = id;
  chat.editSource = source;
  chat.editText = summary.title;
}

export function cancelRename(): void {
  chat.editingId = null;
  chat.editSource = null;
  chat.editText = '';
}

export async function commitRename(): Promise<void> {
  const id = chat.editingId;
  if (!id) return;
  const title = chat.editText.trim();
  const current = chat.conversations.find((item) => item.id === id)?.title ?? '';
  cancelRename();
  if (!title || title === current) return;
  try {
    const updated = await api.updateConversation(id, { title });
    applySummary(updated);
  } catch (error) {
    notify(friendlyError(error), 'error');
  }
}

export function requestDeleteConversation(id: string): void {
  if (chat.streaming) return;
  const summary = chat.conversations.find((item) => item.id === id);
  if (!summary) return;
  chat.confirm = {
    title: '删除这段对话？',
    message: `「${summary.title}」及其中全部消息会从本机永久删除，无法恢复。`,
    confirmLabel: '删除',
  };
  pendingConfirm = async () => {
    try {
      await api.deleteConversation(id);
      chat.conversations = chat.conversations.filter((item) => item.id !== id);
      if (chat.activeId === id) {
        replaceHash('#/new');
        startNewInternal();
      }
      if (chat.editingId === id) cancelRename();
      notify('对话已删除。', 'info');
    } catch (error) {
      notify(friendlyError(error), 'error');
      await refreshConversations();
    }
  };
}

export async function acceptConfirm(): Promise<void> {
  const action = pendingConfirm;
  pendingConfirm = null;
  chat.confirm = null;
  if (action) await action();
}

export function cancelConfirm(): void {
  pendingConfirm = null;
  chat.confirm = null;
}

export function notify(message: string, kind: 'error' | 'info' = 'error'): void {
  if (toastTimer) clearTimeout(toastTimer);
  const id = Date.now();
  chat.toast = { id, message, kind };
  toastTimer = setTimeout(() => {
    if (chat.toast?.id === id) chat.toast = null;
  }, 4200);
}

export function dismissToast(): void {
  if (toastTimer) clearTimeout(toastTimer);
  chat.toast = null;
}

function flushDeltas(): void {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  if (pendingDeltas.size === 0) return;
  const active = chat.active;
  if (active) {
    for (const [messageId, text] of pendingDeltas) {
      const message = active.messages.find((item) => item.id === messageId);
      if (message) message.content += text;
    }
  }
  pendingDeltas.clear();
}

function queueDelta(messageId: number, text: string): void {
  pendingDeltas.set(messageId, `${pendingDeltas.get(messageId) ?? ''}${text}`);
  if (!rafId) {
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      flushDeltas();
    });
  }
}

function lastAssistant(): Message | undefined {
  const messages = chat.active?.messages;
  if (!messages) return undefined;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]!;
    if (message.role === 'assistant') return message;
  }
  return undefined;
}

function isAbortLike(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  );
}

function streamErrorMessage(error: unknown): string {
  if (api.isApiError(error)) return error.message;
  return '连接中断，请重试。';
}

function markLastStreamingAsError(message: string): void {
  const last = lastAssistant();
  if (!last) return;
  if (last.status === 'streaming') {
    last.status = 'error';
    last.meta = {
      ...last.meta,
      error: { code: 'CONNECTION_LOST', message },
    };
  }
}

function handleStart(event: StartEvent, isRegenerate: boolean): void {
  applySummary(event.conversation);
  if (!chat.active || chat.active.conversation.id !== event.conversation.id) {
    chat.activeId = event.conversation.id;
    chat.active = { conversation: event.conversation, messages: [] };
  }
  const messages = chat.active.messages;
  if (isRegenerate) {
    while (messages.length > 0 && messages[messages.length - 1]!.role === 'assistant') {
      messages.pop();
    }
    if (messages[messages.length - 1]?.id !== event.userMessage.id) {
      messages.push(event.userMessage);
    }
    messages.push(event.assistantMessage);
  } else {
    messages.push(event.userMessage, event.assistantMessage);
  }
  applySummary(event.conversation);
}

function handleDone(event: DoneEvent): void {
  flushDeltas();
  if (chat.active) {
    const index = chat.active.messages.findIndex((item) => item.id === event.message.id);
    if (index >= 0) chat.active.messages.splice(index, 1, event.message);
    else chat.active.messages.push(event.message);
  }
  applySummary(event.conversation);
}

function handleErrorEvent(event: ErrorEvent): void {
  flushDeltas();
  if (chat.active) {
    const index = chat.active.messages.findIndex((item) => item.id === event.message.id);
    if (index >= 0) chat.active.messages.splice(index, 1, event.message);
    else chat.active.messages.push(event.message);
  }
  applySummary(event.conversation);
  if (event.error.code === 'OLLAMA_OFFLINE') void refreshStatus(true);
}

async function reconcileConversation(id: string): Promise<boolean> {
  for (let attempt = 0; attempt < 24; attempt += 1) {
    try {
      const detail = await api.getConversation(id);
      if (detail.messages.some((message) => message.status === 'streaming')) {
        await sleep(100);
        continue;
      }
      if (chat.activeId === id) {
        chat.active = detail;
        applySummary(detail.conversation);
      }
      return true;
    } catch (error) {
      if (api.isApiError(error) && error.status === 404) return false;
    }
    await sleep(100);
  }
  return false;
}

async function consumeEvents(
  stream: AsyncGenerator<StreamEvent, void, unknown>,
  controller: AbortController,
  isRegenerate: boolean,
  onStarted: () => void,
): Promise<{ started: boolean; terminal: boolean }> {
  let started = false;
  let terminal = false;
  for await (const event of stream) {
    if (event.type === 'start') {
      started = true;
      onStarted();
      handleStart(event, isRegenerate);
    } else if (event.type === 'delta') {
      queueDelta(event.messageId, event.text);
    } else if (event.type === 'done') {
      terminal = true;
      handleDone(event);
    } else if (event.type === 'error') {
      terminal = true;
      handleErrorEvent(event);
    }
  }
  if (!terminal && !controller.signal.aborted) {
    markLastStreamingAsError('回复流意外结束，请重试。');
    if (chat.activeId) await reconcileConversation(chat.activeId);
  }
  return { started, terminal };
}

export async function sendMessage(): Promise<void> {
  if (chat.streaming || chat.imagesLoading) return;
  const raw = chat.input;
  const text = raw.trim();
  const images = [...chat.pendingImages];
  if (!text && images.length === 0) return;
  const model = currentModel.value;
  if (!chat.status?.ollamaReachable) {
    chat.composerError = 'Ollama 未连接。请先运行 Start-Ollama.cmd，再点重试。';
    return;
  }
  if (!model || !isModelAvailable(model)) {
    chat.composerError = '当前没有可用的本地模型，请先选择一个已安装的模型。';
    return;
  }

  chat.composerError = null;
  const controller = new AbortController();
  activeController = controller;
  chat.streaming = true;
  chat.stopping = false;
  chat.input = '';
  chat.pendingImages = [];
  let createdId: string | null = null;
  let started = false;

  try {
    let conversationId = chat.activeId;
    if (!conversationId) {
      const summary = await api.createConversation(model);
      createdId = summary.id;
      conversationId = summary.id;
      chat.activeId = summary.id;
      chat.active = { conversation: summary, messages: [] };
      applySummary(summary);
      history.replaceState(null, '', conversationHash(summary.id));
    }

    const result = await consumeEvents(
      api.streamMessage(conversationId, text, images, controller.signal),
      controller,
      false,
      () => {
        started = true;
      },
    );
    started = result.started;
  } catch (error) {
    flushDeltas();
    if (controller.signal.aborted || isAbortLike(error)) {
      const last = lastAssistant();
      if (last && last.status === 'streaming') last.status = 'stopped';
      const settled = chat.activeId ? await reconcileConversation(chat.activeId) : false;
      if (createdId && !started && settled && chat.active?.messages.length === 0) {
        // The user stopped before the first turn reached the server: clean up the
        // empty conversation we just created instead of leaving a ghost entry.
        try {
          await api.deleteConversation(createdId);
        } catch {
          // It may already be gone.
        }
        chat.conversations = chat.conversations.filter((item) => item.id !== createdId);
        if (chat.activeId === createdId) {
          chat.activeId = null;
          chat.active = null;
          replaceHash('#/new');
        }
      }
    } else if (!started) {
      chat.composerError = streamErrorMessage(error);
      if (!chat.input) chat.input = raw;
      if (chat.pendingImages.length === 0) chat.pendingImages = images;
      if (createdId) {
        try {
          await api.deleteConversation(createdId);
        } catch {
          // Best effort cleanup; refreshConversations below will fix the list.
        }
        chat.conversations = chat.conversations.filter((item) => item.id !== createdId);
        if (chat.activeId === createdId) {
          chat.activeId = null;
          chat.active = null;
          replaceHash('#/new');
        }
      }
    } else {
      markLastStreamingAsError(streamErrorMessage(error));
      if (chat.activeId) await reconcileConversation(chat.activeId);
    }
  } finally {
    flushDeltas();
    if (activeController === controller) activeController = null;
    chat.streaming = false;
    chat.stopping = false;
  }
}

export function stopGeneration(): void {
  if (!chat.streaming || chat.stopping) return;
  chat.stopping = true;
  activeController?.abort();
}

export async function regenerateLast(): Promise<void> {
  if (chat.streaming || !chat.active) return;
  const messages = chat.active.messages;
  const last = messages[messages.length - 1];
  if (!last || last.role !== 'assistant') return;
  const model = currentModel.value;
  if (!chat.status?.ollamaReachable) {
    chat.composerError = 'Ollama 未连接。请先启动本地 Ollama，再重试。';
    return;
  }
  if (!model || !isModelAvailable(model)) {
    chat.composerError = '当前模型不可用，请先选择一个已安装的模型。';
    return;
  }

  chat.composerError = null;
  const conversationId = chat.active.conversation.id;
  const controller = new AbortController();
  activeController = controller;
  chat.streaming = true;
  chat.stopping = false;
  let started = false;

  try {
    await consumeEvents(
      api.regenerateMessage(conversationId, controller.signal),
      controller,
      true,
      () => {
        started = true;
      },
    );
  } catch (error) {
    flushDeltas();
    if (controller.signal.aborted || isAbortLike(error)) {
      const lastMessage = lastAssistant();
      if (lastMessage && lastMessage.status === 'streaming') lastMessage.status = 'stopped';
      await reconcileConversation(conversationId);
    } else if (!started) {
      chat.composerError = streamErrorMessage(error);
    } else {
      markLastStreamingAsError(streamErrorMessage(error));
      await reconcileConversation(conversationId);
    }
  } finally {
    flushDeltas();
    if (activeController === controller) activeController = null;
    chat.streaming = false;
    chat.stopping = false;
  }
}

export function clearToast(): void {
  dismissToast();
}

export function toggleSidebar(): void {
  chat.sidebarOpen = !chat.sidebarOpen;
}

export function closeSidebar(): void {
  chat.sidebarOpen = false;
}

export { DEFAULT_TITLE };
export type { ConversationDetail, ConversationSummary, Message, StatusResponse, ApiError };
