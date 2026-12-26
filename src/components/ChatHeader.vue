<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import * as store from '../store';
import { PALETTES } from '../store';

const state = store.chat;

const activeTitle = computed(() => state.active?.conversation.title ?? '新对话');
const editingHeader = computed(
  () =>
    state.activeId !== null &&
    state.editSource === 'header' &&
    state.editingId === state.activeId,
);
const renameInput = ref<HTMLInputElement | null>(null);

watch(editingHeader, async (editing) => {
  if (editing) {
    await nextTick();
    renameInput.value?.focus();
    renameInput.value?.select();
  }
});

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

function beginTitleEdit(): void {
  if (!state.activeId || !state.active || state.streaming) return;
  store.beginRename(state.activeId, 'header');
}

function swatch(palette: (typeof PALETTES)[number]): string {
  return state.theme === 'dark' ? palette.dark : palette.light;
}
</script>

<template>
  <header class="chat-header">
    <button
      class="icon-button menu-button"
      type="button"
      aria-label="打开对话侧栏"
      title="对话列表"
      @click="store.toggleSidebar()"
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path
          d="M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM9 4v16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </button>

    <span class="header-crumb">对话</span>
    <span class="header-slash" aria-hidden="true">/</span>

    <div class="header-title">
      <template v-if="editingHeader">
        <input
          ref="renameInput"
          v-model="state.editText"
          class="title-input"
          type="text"
          maxlength="80"
          aria-label="对话标题"
          @keydown="onRenameKeydown"
          @blur="store.commitRename()"
        />
      </template>
      <template v-else>
        <h1 class="header-title-text" :title="activeTitle">{{ activeTitle }}</h1>
        <button
          v-if="state.active && state.activeId && !state.streaming"
          class="icon-button title-edit"
          type="button"
          aria-label="重命名当前对话"
          title="重命名"
          @click="beginTitleEdit()"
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
      </template>
    </div>

    <div class="header-actions">
      <div class="palette-switcher" role="group" aria-label="强调色">
        <button
          v-for="palette in PALETTES"
          :key="palette.id"
          class="palette-dot"
          :class="{ selected: state.palette === palette.id }"
          type="button"
          :style="{ '--swatch': swatch(palette) }"
          :aria-label="`${palette.name}配色`"
          :aria-pressed="state.palette === palette.id"
          :title="palette.name"
          @click="store.setPalette(palette.id)"
        ></button>
      </div>

      <button
        class="icon-button theme-button"
        type="button"
        :aria-label="state.theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'"
        :title="state.theme === 'dark' ? '浅色主题' : '深色主题'"
        @click="store.toggleTheme()"
      >
        <svg v-if="state.theme === 'dark'" viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
          <path
            d="M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
        <svg v-else viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
          <path
            d="M20.5 14a9 9 0 0 1-10.5-11A9.3 9.3 0 1 0 20.5 14Z"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
    </div>
  </header>
</template>
