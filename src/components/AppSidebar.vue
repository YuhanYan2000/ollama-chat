<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import type { ConversationSummary } from '../../shared/types';
import { groupConversations } from '../lib/format';
import * as store from '../store';
import RelayFox from './RelayFox.vue';

const state = store.chat;
const search = ref('');
const renameInput = ref<HTMLInputElement | null>(null);

const visibleConversations = computed(() => {
  const query = search.value.trim().toLowerCase();
  if (!query) return state.conversations;
  return state.conversations.filter((item) => item.title.toLowerCase().includes(query));
});
const grouped = computed(() => groupConversations(visibleConversations.value));
const online = computed(() => state.status?.ollamaReachable === true);
const serverState = computed<'checking' | 'online' | 'offline'>(() => {
  if (state.statusLoading) return 'checking';
  if (!state.status) return state.statusError ? 'offline' : 'checking';
  return online.value ? 'online' : 'offline';
});
const serverLabel = computed(() => {
  if (serverState.value === 'online') return '本地';
  if (serverState.value === 'checking') return '检测中';
  return '离线';
});
const serverTitle = computed(() => {
  if (online.value && state.status?.ollamaVersion) {
    return `Ollama ${state.status.ollamaVersion} · 点击刷新连接`;
  }
  return online.value ? 'Ollama 已连接 · 点击刷新' : 'Ollama 未连接 · 点击重试';
});
const restartTitle = computed(() => {
  if (state.restarting) return '正在重启服务…';
  if (state.streaming) return '重启服务（会中断正在生成的回复）';
  return '重启服务';
});

watch(
  () => [state.editingId, state.editSource] as const,
  async ([id, source]) => {
    if (id && source === 'sidebar') {
      await nextTick();
      renameInput.value?.focus();
      renameInput.value?.select();
    }
  },
);

function onRenameKeydown(event: KeyboardEvent): void {
  if (event.isComposing) return;
  if (event.key === 'Enter') {
    event.preventDefault();
    void store.commitRename();
  } else if (event.key === 'Escape') {
    event.preventDefault();
    store.cancelRename();
  }
}

function isGenerating(item: ConversationSummary): boolean {
  return state.streaming && state.activeId === item.id;
}

function refresh(): void {
  void store.refreshStatus(false);
}

function restartService(): void {
  void store.restartService();
}
</script>

<template>
  <aside class="sidebar" :class="{ 'is-open': state.sidebarOpen }" aria-label="对话侧栏">
    <div class="brand">
      <RelayFox class="brand-fox" />
      <div class="brand-name">本地对话</div>
      <button
        class="service-restart-button"
        :class="{ 'is-restarting': state.restarting }"
        type="button"
        :disabled="state.restarting"
        :aria-label="state.restarting ? '正在重启服务' : '重启服务'"
        :aria-busy="state.restarting ? 'true' : 'false'"
        :title="restartTitle"
        @click="restartService()"
      >
        <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
          <path
            d="M20 11a8 8 0 1 0-2.3 6.7M20 4v7h-7"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
    </div>

    <button
      class="new-chat"
      type="button"
      :disabled="state.streaming"
      aria-label="开始新对话"
      @click="store.newConversation()"
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path
          d="M12 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M9 15l1-4 9-9 3 3-9 9-4 1Z"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      <span>新建对话</span>
      <kbd class="new-chat-key">Ctrl K</kbd>
    </button>

    <label class="sidebar-search">
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
        <path
          d="M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM15 15l6 6"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
        />
      </svg>
      <input
        v-model="search"
        type="search"
        placeholder="搜索对话"
        aria-label="搜索对话"
        autocomplete="off"
      />
    </label>

    <nav class="conv-list" aria-label="历史对话">
      <div v-if="state.listError" class="list-message">
        <p>{{ state.listError }}</p>
        <button class="text-button" type="button" @click="store.refreshConversations()">重新加载</button>
      </div>
      <div v-else-if="state.listLoading && !state.conversations.length" class="list-skeleton" aria-hidden="true">
        <span></span><span></span><span></span><span></span>
      </div>
      <div v-else-if="!state.conversations.length" class="list-empty">
        还没有对话。<br />从一句话开始吧。
      </div>
      <div v-else-if="!grouped.length" class="list-empty">没有匹配的对话</div>

      <section v-for="group in grouped" :key="group.label" class="conv-group">
        <h2 class="group-label">{{ group.label }}</h2>
        <ul class="conv-items">
          <li v-for="item in group.items" :key="item.id" class="conv-item">
            <div
              v-if="state.editingId === item.id && state.editSource === 'sidebar'"
              class="conv-row is-editing"
            >
              <input
                ref="renameInput"
                v-model="state.editText"
                class="rename-input"
                type="text"
                maxlength="80"
                aria-label="对话标题"
                @keydown="onRenameKeydown"
                @blur="store.commitRename()"
              />
            </div>
            <div
              v-else
              class="conv-row"
              :class="{ active: state.activeId === item.id, 'is-generating': isGenerating(item) }"
            >
              <button
                class="conv-open"
                type="button"
                :aria-current="state.activeId === item.id ? 'true' : undefined"
                :disabled="state.streaming && state.activeId !== item.id"
                @click="store.selectConversation(item.id)"
              >
                <span class="conv-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="16" height="16">
                    <path
                      d="M20 14a3 3 0 0 1-3 3H9l-5 4V7a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3Z"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.7"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                </span>
                <span class="conv-title">{{ item.title }}</span>
                <span v-if="isGenerating(item)" class="conv-spinner" aria-label="正在生成"></span>
              </button>
              <span class="row-actions">
                <button
                  class="row-icon"
                  type="button"
                  title="重命名"
                  aria-label="重命名对话"
                  :disabled="state.streaming"
                  @click="store.beginRename(item.id, 'sidebar')"
                >
                  <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true">
                    <path
                      d="m13.6 4.1 2.3 2.3M4.2 15.8l.9-3.9L13.6 3.4a1.2 1.2 0 0 1 1.7 0l1.3 1.3a1.2 1.2 0 0 1 0 1.7l-8.5 8.5-3.9.9Z"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.4"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                </button>
                <button
                  class="row-icon danger"
                  type="button"
                  title="删除"
                  aria-label="删除对话"
                  :disabled="state.streaming"
                  @click="store.requestDeleteConversation(item.id)"
                >
                  <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true">
                    <path
                      d="M4 6h12M8 6V4.5h4V6m-6.5 0 .6 9.2a1 1 0 0 0 1 .9h5.8a1 1 0 0 0 1-.9l.6-9.2M8.4 9v4.4m3.2-4.4v4.4"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.4"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                </button>
              </span>
            </div>
          </li>
        </ul>
      </section>
    </nav>

    <button
      class="sidebar-status"
      :class="serverState"
      type="button"
      :title="serverTitle"
      :aria-label="serverTitle"
      @click="refresh()"
    >
      <svg class="server-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path
          d="M3 4h18v6H3zM3 14h18v6H3zM7 7h1M7 17h1"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      <span class="server-copy">
        <strong>Ollama</strong>
        <small>127.0.0.1:11434</small>
      </span>
      <span class="server-state"><i aria-hidden="true"></i>{{ serverLabel }}</span>
    </button>
  </aside>
</template>
