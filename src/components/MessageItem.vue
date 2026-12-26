<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { imageDataUrl } from '../../shared/images';
import type { Message, MessageImage } from '../../shared/types';
import { copyText } from '../lib/clipboard';
import { formatClock, friendlyModelName } from '../lib/format';
import * as store from '../store';
import ImageLightbox from './ImageLightbox.vue';
import MarkdownBlock from './MarkdownBlock.vue';
import RelayFox from './RelayFox.vue';

const props = defineProps<{
  message: Message;
  isLastAssistant: boolean;
}>();

const state = store.chat;
const copied = ref(false);
const lightboxImage = ref<MessageImage | null>(null);
let copiedTimer: ReturnType<typeof setTimeout> | undefined;

const isAssistant = computed(() => props.message.role === 'assistant');
const isStreaming = computed(() => props.message.status === 'streaming');
const hasContent = computed(() => props.message.content.trim().length > 0);
const isThinking = computed(() => isStreaming.value && !hasContent.value);
const omitted = computed(() => props.message.meta.omittedMessages ?? 0);
const modelName = computed(
  () => props.message.meta.model ?? state.active?.conversation.model ?? '',
);
const assistantName = computed(() => friendlyModelName(modelName.value) || '本地模型');

const errorMessage = computed(() => {
  if (props.message.status === 'error') {
    return props.message.meta.error?.message ?? '生成失败，请重试。';
  }
  if (props.message.status === 'interrupted') {
    return props.message.meta.error?.message ?? '上次生成被中断，请重试。';
  }
  return '';
});
const errorTitle = computed(() =>
  props.message.status === 'interrupted' ? '上次生成被中断' : '生成失败',
);
const lengthReached = computed(
  () => props.message.status === 'complete' && props.message.meta.doneReason === 'length',
);
const emptyReplyNote = computed(() => {
  if (hasContent.value || isStreaming.value) return '';
  if (props.message.status === 'complete') return '模型没有返回内容。';
  if (props.message.status === 'stopped') return '尚未生成内容便已停止。';
  return '';
});
const metricsText = computed(() => {
  if (props.message.status !== 'complete') return '';
  const meta = props.message.meta;
  const parts: string[] = [];
  if (meta.durationMs && meta.durationMs > 0) {
    parts.push(`${(meta.durationMs / 1000).toFixed(1)} s`);
  }
  if (meta.tokensPerSecond && meta.tokensPerSecond > 0) {
    parts.push(`${meta.tokensPerSecond.toFixed(1)} tok/s`);
  }
  return parts.join(' · ');
});
const canRegenerate = computed(
  () =>
    props.isLastAssistant &&
    !state.streaming &&
    (props.message.status === 'complete' || props.message.status === 'stopped'),
);
const canRetry = computed(() => props.isLastAssistant && !state.streaming);

async function copyMessage(): Promise<void> {
  const ok = await copyText(props.message.content);
  if (!ok) {
    store.notify('复制失败，请手动选择文本。', 'error');
    return;
  }
  copied.value = true;
  if (copiedTimer) clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => {
    copied.value = false;
  }, 1600);
}

function regenerate(): void {
  if (!canRegenerate.value) return;
  void store.regenerateLast();
}

function retry(): void {
  if (!canRetry.value) return;
  void store.regenerateLast();
}

function openImage(image: MessageImage): void {
  lightboxImage.value = image;
}

onBeforeUnmount(() => {
  if (copiedTimer) clearTimeout(copiedTimer);
});
</script>

<template>
  <div
    class="message"
    :class="[message.role, message.status]"
    :aria-label="isAssistant ? '本地模型回复' : '你的消息'"
  >
    <template v-if="!isAssistant">
      <div class="user-bubble">
        <span class="user-prompt-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="18" height="18">
            <path
              d="M6 5l7 7-7 7"
              fill="none"
              stroke="currentColor"
              stroke-width="2.7"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </span>
        <div class="user-content">
          <div
            v-if="message.images.length > 0"
            class="user-images"
            :class="`count-${Math.min(message.images.length, 4)}`"
          >
            <button
              v-for="(image, index) in message.images"
              :key="`${index}-${image.name ?? image.sizeBytes}`"
              class="user-image-button"
              type="button"
              :aria-label="`查看第 ${index + 1} 张图片${image.name ? `：${image.name}` : ''}`"
              :title="`${image.name ?? '图片'} · ${image.width}×${image.height}`"
              @click="openImage(image)"
            >
              <img
                :src="imageDataUrl(image)"
                :alt="image.name ?? `用户上传的图片 ${index + 1}`"
                loading="lazy"
              />
            </button>
          </div>
          <span v-if="message.content" class="user-text">{{ message.content }}</span>
        </div>
      </div>
    </template>

    <template v-else>
      <div class="assistant-avatar" aria-hidden="true">
        <RelayFox />
      </div>
      <div class="assistant-body">
        <div class="assistant-head">
          <span class="assistant-name" :title="modelName">{{ assistantName }}</span>
          <time class="assistant-time" :datetime="message.createdAt">{{ formatClock(message.createdAt) }}</time>
        </div>

        <div v-if="omitted > 0" class="context-note">
          <svg viewBox="0 0 18 18" width="13" height="13" aria-hidden="true">
            <circle cx="9" cy="9" r="6.4" fill="none" stroke="currentColor" stroke-width="1.3" />
            <path d="M9 8.1v4.1M9 5.5v.2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
          </svg>
          <span>上下文有限，本次未发送更早的 {{ omitted }} 条消息</span>
        </div>

        <div v-if="isThinking" class="thinking" role="status">
          <span class="thinking-label">正在思考</span>
          <span class="thinking-dots" aria-hidden="true"><i></i><i></i><i></i></span>
          <span class="thinking-hint">首次加载模型可能需要更久</span>
        </div>

        <MarkdownBlock v-if="hasContent" :source="message.content" :streaming="isStreaming" />
        <span v-if="isStreaming && hasContent" class="stream-cursor" aria-hidden="true"></span>

        <p v-if="emptyReplyNote" class="empty-reply">{{ emptyReplyNote }}</p>

        <div v-if="errorMessage" class="message-error" role="alert">
          <span class="error-mark" aria-hidden="true">!</span>
          <div class="error-copy">
            <strong>{{ errorTitle }}</strong>
            <p>{{ errorMessage }}</p>
          </div>
          <button v-if="canRetry" class="retry-button" type="button" @click="retry()">重试</button>
        </div>

        <p v-if="message.status === 'stopped'" class="reply-note">已停止生成</p>
        <p v-if="lengthReached" class="reply-note">已达到长度上限，回复可能未结束。</p>

        <footer v-if="!isStreaming" class="assistant-foot">
          <div class="assistant-actions">
            <button
              class="message-action"
              type="button"
              :aria-label="copied ? '已复制回复' : '复制回复'"
              :title="copied ? '已复制' : '复制回复'"
              @click="copyMessage()"
            >
              <svg v-if="copied" viewBox="0 0 18 18" width="13" height="13" aria-hidden="true">
                <path d="m3.5 9.4 3.6 3.5 7.4-8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
              <svg v-else viewBox="0 0 18 18" width="13" height="13" aria-hidden="true">
                <rect x="6.3" y="6.3" width="8.2" height="8.2" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.4" />
                <path d="M11.6 6.3V4.9a1.5 1.5 0 0 0-1.5-1.5H4.9a1.5 1.5 0 0 0-1.5 1.5v5.2a1.5 1.5 0 0 0 1.5 1.5h1.4" fill="none" stroke="currentColor" stroke-width="1.4" />
              </svg>
            </button>
            <button
              v-if="canRegenerate"
              class="message-action"
              type="button"
              aria-label="重新生成这条回复"
              title="重新生成"
              @click="regenerate()"
            >
              <svg viewBox="0 0 18 18" width="13" height="13" aria-hidden="true">
                <path d="M14.2 8.1A5.3 5.3 0 1 0 14 11.2M14.6 3.8v4.6h-4.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </button>
          </div>
          <div class="assistant-meta">
            <span v-if="metricsText">{{ metricsText }}</span>
          </div>
        </footer>
      </div>
    </template>

    <ImageLightbox
      v-if="lightboxImage"
      :image="lightboxImage"
      @close="lightboxImage = null"
    />
  </div>
</template>
