<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import * as store from '../store';
import MessageItem from './MessageItem.vue';

const state = store.chat;
const messages = computed(() => state.active?.messages ?? []);
const scroller = ref<HTMLElement | null>(null);
const atBottom = ref(true);
let stickToBottom = true;
let lastSeenCount = 0;

const lastAssistantId = computed(() => {
  for (let index = messages.value.length - 1; index >= 0; index -= 1) {
    const message = messages.value[index]!;
    if (message.role === 'assistant') return message.id;
  }
  return -1;
});

const scrollSignature = computed(() => {
  const list = messages.value;
  const last = list[list.length - 1];
  return `${state.activeId ?? ''}:${list.length}:${last?.content.length ?? 0}:${last?.status ?? ''}`;
});

function onScroll(): void {
  const element = scroller.value;
  if (!element) return;
  const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
  stickToBottom = distance < 96;
  atBottom.value = stickToBottom;
}

function scrollToBottom(behavior: ScrollBehavior = 'auto'): void {
  const element = scroller.value;
  if (!element) return;
  element.scrollTo({ top: element.scrollHeight, behavior });
  stickToBottom = true;
  atBottom.value = true;
}

watch(scrollSignature, async () => {
  const count = messages.value.length;
  if (count > lastSeenCount && state.streaming) stickToBottom = true;
  lastSeenCount = count;
  if (!stickToBottom) return;
  await nextTick();
  scrollToBottom('auto');
});

watch(
  () => state.activeId,
  async () => {
    lastSeenCount = messages.value.length;
    stickToBottom = true;
    atBottom.value = true;
    await nextTick();
    scrollToBottom('auto');
  },
);

onMounted(async () => {
  lastSeenCount = messages.value.length;
  await nextTick();
  scrollToBottom('auto');
});
</script>

<template>
  <div class="message-list-wrap">
    <div
      ref="scroller"
      class="message-scroller"
      role="log"
      aria-label="对话消息"
      :aria-busy="state.streaming ? 'true' : 'false'"
      @scroll.passive="onScroll()"
    >
      <div class="thread">
        <MessageItem
          v-for="message in messages"
          :key="message.id"
          :message="message"
          :is-last-assistant="message.id === lastAssistantId"
        />
      </div>
    </div>

    <div class="sr-only" role="status" aria-live="polite">
      {{ state.streaming ? '正在生成回复' : '' }}
    </div>

    <Transition name="fade">
      <button
        v-if="!atBottom"
        class="scroll-bottom"
        type="button"
        aria-label="回到对话底部"
        @click="scrollToBottom('smooth')"
      >
        <svg viewBox="0 0 18 18" width="14" height="14" aria-hidden="true">
          <path d="M9 3.5v10m0 0 4-4m-4 4-4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <span>回到底部</span>
      </button>
    </Transition>
  </div>
</template>
