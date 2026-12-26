<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { MAX_IMAGES_PER_MESSAGE, imageDataUrl } from '../../shared/images';
import * as store from '../store';
import ModelPicker from './ModelPicker.vue';

const state = store.chat;
const currentModel = store.currentModel;
const textarea = ref<HTMLTextAreaElement | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);
const dragActive = ref(false);
const MAX_HEIGHT = 208;

const online = computed(() => state.status?.ollamaReachable === true);
const modelOk = computed(() => store.isModelAvailable(currentModel.value));
const canType = computed(() => online.value && modelOk.value && !state.streaming);
const canSend = computed(
  () =>
    canType.value &&
    !state.imagesLoading &&
    (state.input.trim().length > 0 || state.pendingImages.length > 0) &&
    !state.stopping,
);
const canAttach = computed(
  () =>
    canType.value &&
    !state.imagesLoading &&
    state.pendingImages.length < MAX_IMAGES_PER_MESSAGE,
);
const showShortcut = computed(
  () => online.value && modelOk.value && !state.streaming && state.status?.models.length,
);

const placeholder = computed(() => {
  if (!state.status) return '正在检测本地服务…';
  if (!online.value) return 'Ollama 未连接，请先启动本地 Ollama';
  if (!state.status.models.length) return '未发现本地模型';
  if (!modelOk.value) return '当前模型不可用，请重新选择';
  return state.pendingImages.length > 0
    ? '为图片补充说明（可选）…'
    : '给本地模型发消息，可直接粘贴图片…';
});

const hint = computed(() => {
  if (state.streaming) return state.stopping ? '正在停止…' : '生成中，可随时停止';
  if (!state.status) return '正在检测本地 Ollama…';
  if (!online.value) return 'Ollama 未连接';
  if (!state.status.models.length) return '未发现本地模型';
  if (!modelOk.value) return '当前模型不可用，请重新选择';
  return '';
});

function autoGrow(): void {
  const element = textarea.value;
  if (!element) return;
  element.style.height = 'auto';
  const height = Math.min(element.scrollHeight, MAX_HEIGHT);
  element.style.height = `${height}px`;
  element.style.overflowY = element.scrollHeight > MAX_HEIGHT ? 'auto' : 'hidden';
}

function submit(): void {
  if (state.streaming || !canSend.value) return;
  void store.sendMessage();
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Enter' || event.shiftKey) return;
  if (event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  submit();
}

function openFilePicker(): void {
  if (!canAttach.value) return;
  fileInput.value?.click();
}

function onFileChange(event: Event): void {
  const input = event.target as HTMLInputElement | null;
  const files = input?.files ? Array.from(input.files) : [];
  if (input) input.value = '';
  if (files.length > 0) void store.addPendingImages(files);
}

function onPaste(event: ClipboardEvent): void {
  if (!canType.value) return;
  const items = Array.from(event.clipboardData?.items ?? []);
  const files: File[] = [];
  for (const item of items) {
    if (item.kind !== 'file' || !item.type.startsWith('image/')) continue;
    const file = item.getAsFile();
    if (file) files.push(file);
  }
  if (files.length === 0) return;
  event.preventDefault();
  void store.addPendingImages(files);
}

function onDragOver(event: DragEvent): void {
  if (!canType.value) return;
  if (event.dataTransfer?.types.includes('Files')) dragActive.value = true;
}

function onDragLeave(event: DragEvent): void {
  const next = event.relatedTarget;
  if (!(next instanceof Node) || !(event.currentTarget as HTMLElement).contains(next)) {
    dragActive.value = false;
  }
}

function onDrop(event: DragEvent): void {
  dragActive.value = false;
  if (!canType.value) return;
  const files = Array.from(event.dataTransfer?.files ?? []);
  if (files.length > 0) void store.addPendingImages(files);
}

function onPageShow(event: PageTransitionEvent): void {
  // Chrome may restore a textarea's DOM value on reload without restoring the
  // rest of the app state. The first version deliberately does not keep drafts,
  // so clear any browser-restored value and keep the visible input in sync.
  if (!event.persisted) {
    state.input = '';
    if (textarea.value) textarea.value.value = '';
    void nextTick(autoGrow);
  }
}

watch(
  () => state.input,
  async () => {
    await nextTick();
    autoGrow();
  },
);

watch(
  () => state.streaming,
  async (streaming) => {
    if (!streaming) {
      await nextTick();
      autoGrow();
      dragActive.value = false;
      if (canType.value) textarea.value?.focus();
    }
  },
);

onMounted(() => {
  if (state.input) {
    state.input = '';
    if (textarea.value) textarea.value.value = '';
  }
  window.addEventListener('pageshow', onPageShow);
  autoGrow();
});

onBeforeUnmount(() => {
  window.removeEventListener('pageshow', onPageShow);
});
</script>

<template>
  <div class="composer-wrap">
    <div class="composer-inner">
      <div v-if="state.composerError" class="composer-error" role="alert">
        <span class="composer-error-mark" aria-hidden="true">!</span>
        <span class="composer-error-text">{{ state.composerError }}</span>
        <button
          class="composer-error-close"
          type="button"
          aria-label="关闭提示"
          @click="store.clearComposerError()"
        >
          <svg viewBox="0 0 18 18" width="14" height="14" aria-hidden="true">
            <path d="m4.5 4.5 9 9m0-9-9 9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
          </svg>
        </button>
      </div>

      <form
        class="composer"
        :class="{ 'is-dragging': dragActive }"
        @submit.prevent="submit()"
        @paste="onPaste"
        @dragover.prevent="onDragOver"
        @dragleave="onDragLeave"
        @drop.prevent="onDrop"
      >
        <input
          ref="fileInput"
          class="attachment-file-input"
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          multiple
          tabindex="-1"
          aria-hidden="true"
          @change="onFileChange"
        />

        <div
          v-if="state.pendingImages.length > 0 || state.imagesLoading"
          class="composer-attachments"
          aria-label="待发送图片"
        >
          <div
            v-for="(image, index) in state.pendingImages"
            :key="`${index}-${image.name ?? image.sizeBytes}`"
            class="attachment-preview"
            :title="`${image.name ?? '图片'} · ${image.width}×${image.height}`"
          >
            <img
              :src="imageDataUrl(image)"
              :alt="image.name ?? `待发送图片 ${index + 1}`"
            />
            <button
              class="attachment-remove"
              type="button"
              :aria-label="`移除第 ${index + 1} 张图片`"
              title="移除图片"
              :disabled="state.streaming"
              @click="store.removePendingImage(index)"
            >
              <svg viewBox="0 0 20 20" width="11" height="11" aria-hidden="true">
                <path
                  d="m5.5 5.5 9 9m0-9-9 9"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                />
              </svg>
            </button>
          </div>
          <span v-if="state.imagesLoading" class="attachment-loading" role="status">
            <span class="attachment-spinner" aria-hidden="true"></span>
            正在读取图片…
          </span>
        </div>

        <div class="composer-entry">
          <span class="composer-prompt-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="25" height="25">
              <path
                d="M6 5l7 7-7 7"
                fill="none"
                stroke="currentColor"
                stroke-width="2.6"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </span>
          <label class="sr-only" for="composer-input">给本地模型发消息</label>
          <textarea
            id="composer-input"
            ref="textarea"
            v-model="state.input"
            class="composer-input"
            rows="1"
            :placeholder="placeholder"
            :disabled="!canType"
            aria-label="消息内容"
            autocomplete="off"
            @input="autoGrow()"
            @keydown="onKeydown"
          ></textarea>
        </div>
        <div class="composer-bar">
          <ModelPicker />
          <button
            class="attach-image-button"
            type="button"
            :disabled="!canAttach"
            aria-label="添加图片"
            title="添加图片（也可以直接粘贴）"
            @click="openFilePicker()"
          >
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <rect
                x="3.5"
                y="5"
                width="17"
                height="14"
                rx="2"
                fill="none"
                stroke="currentColor"
                stroke-width="1.7"
              />
              <circle cx="8.5" cy="10" r="1.4" fill="currentColor" />
              <path
                d="m4 17 4.5-4 3 3 2.5-2.5L20 18M18.5 2.5v5M16 5h5"
                fill="none"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
          <span class="composer-hint">
            <template v-if="showShortcut">
              <kbd>Shift</kbd> + <kbd>Enter</kbd> 换行
            </template>
            <template v-else>{{ hint }}</template>
          </span>
          <button
            v-if="state.streaming"
            class="stop-button"
            type="button"
            :disabled="state.stopping"
            @click="store.stopGeneration()"
          >
            <span class="stop-square" aria-hidden="true"></span>
            <span>{{ state.stopping ? '停止中…' : '停止' }}</span>
          </button>
          <button
            v-else
            class="send-button"
            type="submit"
            :disabled="!canSend"
            aria-label="发送消息"
            title="发送 (Enter)"
          >
            <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
              <path d="M10 15.5v-11m0 0L5.5 9M10 4.5 14.5 9" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
        </div>
      </form>
      <p class="composer-footnote">内容由本机模型生成，请核对重要信息。</p>
    </div>
  </div>
</template>
