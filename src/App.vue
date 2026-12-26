<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue';
import AppSidebar from './components/AppSidebar.vue';
import ChatHeader from './components/ChatHeader.vue';
import Composer from './components/Composer.vue';
import ConfirmDialog from './components/ConfirmDialog.vue';
import EmptyState from './components/EmptyState.vue';
import MessageList from './components/MessageList.vue';
import RelayFox from './components/RelayFox.vue';
import * as store from './store';

const state = store.chat;

const showEmpty = computed(
  () => !state.active || state.active.messages.length === 0,
);
const showBoot = computed(
  () => !state.ready || (state.conversationLoading && !state.active),
);
const offline = computed(() => state.status !== null && !state.status.ollamaReachable);
const serviceDown = computed(() => state.status === null && state.statusError !== null);

let pollTimer: number | undefined;

function pollStatus(): void {
  if (!state.ready || state.streaming) return;
  if (!state.status?.ollamaReachable) void store.refreshStatus(true);
}

function onWindowFocus(): void {
  if (!state.ready || state.streaming) return;
  void store.refreshStatus(true);
}

function onKeydown(event: KeyboardEvent): void {
  if (event.ctrlKey && !event.altKey && !event.metaKey && event.key.toLowerCase() === 'k') {
    if (state.confirm || state.editingId) return;
    event.preventDefault();
    if (!state.streaming) store.newConversation();
    return;
  }
  if (event.key === 'Escape' && state.sidebarOpen) store.closeSidebar();
}

onMounted(() => {
  void store.initialize();
  pollTimer = window.setInterval(pollStatus, 5000);
  window.addEventListener('focus', onWindowFocus);
  window.addEventListener('keydown', onKeydown);
});

onBeforeUnmount(() => {
  if (pollTimer) clearInterval(pollTimer);
  window.removeEventListener('focus', onWindowFocus);
  window.removeEventListener('keydown', onKeydown);
});
</script>

<template>
  <div class="app-shell">
    <AppSidebar />
    <button
      v-if="state.sidebarOpen"
      class="sidebar-scrim"
      type="button"
      aria-label="关闭对话侧栏"
      @click="store.closeSidebar()"
    ></button>

    <main class="main">
      <ChatHeader />

      <div v-if="offline" class="offline-banner" role="status">
        <span class="offline-mark" aria-hidden="true"></span>
        <div class="offline-copy">
          <strong>Ollama 未连接</strong>
          <span>请先运行根目录的 Start-Ollama.cmd，然后重试。</span>
        </div>
        <button
          class="offline-retry"
          type="button"
          :disabled="state.statusLoading"
          @click="store.refreshStatus(false)"
        >
          {{ state.statusLoading ? '正在重试…' : '重试连接' }}
        </button>
      </div>

      <div v-else-if="serviceDown" class="offline-banner" role="alert">
        <span class="offline-mark" aria-hidden="true"></span>
        <div class="offline-copy">
          <strong>对话服务未连接</strong>
          <span>{{ state.statusError }}</span>
        </div>
        <button
          class="offline-retry"
          type="button"
          :disabled="state.statusLoading"
          @click="store.refreshStatus(false)"
        >
          {{ state.statusLoading ? '正在重试…' : '重试' }}
        </button>
      </div>

      <section class="stage" aria-label="对话内容">
        <div v-if="showBoot" class="boot-state" role="status">
          <span class="boot-mark" aria-hidden="true">
            <RelayFox class="boot-fox" />
          </span>
          <span>正在打开本地对话…</span>
        </div>
        <EmptyState v-else-if="showEmpty" />
        <MessageList v-else />
      </section>

      <Composer />
    </main>

    <ConfirmDialog />

    <Transition name="toast">
      <div
        v-if="state.toast"
        class="toast"
        :class="state.toast.kind"
        role="status"
        aria-live="polite"
      >
        <span class="toast-dot" aria-hidden="true"></span>
        <span class="toast-text">{{ state.toast.message }}</span>
        <button class="toast-close" type="button" aria-label="关闭提示" @click="store.dismissToast()">
          <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true">
            <path d="m5.5 5.5 9 9m0-9-9 9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
          </svg>
        </button>
      </div>
    </Transition>
  </div>
</template>
