<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { ModelInfo } from '../../shared/types';
import { friendlyModelName, modelSize, modelSpec } from '../lib/format';
import * as store from '../store';

const state = store.chat;
const current = store.currentModel;
const models = computed(() => state.status?.models ?? []);
const selected = computed(() => models.value.find((model) => model.name === current.value));
const disabled = computed(
  () => state.streaming || !state.status?.ollamaReachable || models.value.length === 0,
);
const open = ref(false);
const root = ref<HTMLElement | null>(null);

const label = computed(() => {
  if (selected.value) return friendlyModelName(selected.value.name);
  return current.value ? friendlyModelName(current.value) : '选择模型';
});
const buttonTitle = computed(() => {
  if (disabled.value && !state.status?.ollamaReachable) return 'Ollama 未连接';
  if (selected.value) {
    return [selected.value.name, modelSpec(selected.value), modelSize(selected.value)]
      .filter(Boolean)
      .join(' · ');
  }
  if (current.value) return `${current.value} · 当前模型不可用，请重新选择`;
  return '选择本地模型';
});

function toggle(): void {
  if (disabled.value) return;
  open.value = !open.value;
}

function choose(model: ModelInfo): void {
  open.value = false;
  void store.setModel(model.name);
}

function onDocumentPointerDown(event: PointerEvent): void {
  if (!open.value) return;
  if (root.value && !root.value.contains(event.target as Node)) open.value = false;
}

function onDocumentKeydown(event: KeyboardEvent): void {
  if (open.value && event.key === 'Escape') open.value = false;
}

watch(disabled, (value) => {
  if (value) open.value = false;
});

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown);
  document.addEventListener('keydown', onDocumentKeydown);
});

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown);
  document.removeEventListener('keydown', onDocumentKeydown);
});
</script>

<template>
  <div ref="root" class="model-picker">
    <button
      class="model-button"
      type="button"
      :disabled="disabled"
      :aria-expanded="open"
      aria-haspopup="menu"
      :aria-label="`选择本地模型：${label}`"
      :title="buttonTitle"
      @click="toggle()"
    >
      <span class="model-sigil" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="18" height="18">
          <path
            d="M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </span>
      <span class="model-copy">
        <span class="model-name">{{ label }}</span>
      </span>
      <svg class="model-chevron" :class="{ open }" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
        <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </button>

    <Transition name="model-pop">
      <div v-if="open" class="model-menu" role="menu" aria-label="选择本地模型">
        <div class="model-menu-head">
          <span>本机模型</span>
          <span class="model-count">{{ models.length }}</span>
        </div>
        <div class="model-options">
          <button
            v-for="model in models"
            :key="model.name"
            class="model-option"
            :class="{ selected: model.name === current }"
            type="button"
            role="menuitemradio"
            :aria-checked="model.name === current"
            @click="choose(model)"
          >
            <span class="option-check" aria-hidden="true">
              <svg v-if="model.name === current" viewBox="0 0 16 16" width="13" height="13">
                <path d="m3 8.4 3.2 3.2L13 4.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </span>
            <span class="option-copy">
              <strong>{{ model.name }}</strong>
              <small>{{ [modelSpec(model), modelSize(model)].filter(Boolean).join(' · ') }}</small>
            </span>
          </button>
        </div>
        <div class="model-menu-foot">列表来自本机 Ollama</div>
      </div>
    </Transition>
  </div>
</template>
