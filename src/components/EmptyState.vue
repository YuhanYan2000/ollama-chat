<script setup lang="ts">
import { computed } from 'vue';
import * as store from '../store';
import RelayFox from './RelayFox.vue';

const state = store.chat;
const currentModel = store.currentModel;

const suggestions = [
  '用三句话解释什么是注意力机制。',
  '帮我润色一段周报，让它更简洁、有条理。',
  '写一个批量重命名文件的 Python 脚本，并解释用法。',
];

const canCompose = computed(
  () =>
    state.status?.ollamaReachable === true &&
    store.isModelAvailable(currentModel.value) &&
    !state.streaming,
);
</script>

<template>
  <section class="empty-state">
    <RelayFox class="empty-fox" />
    <h2 class="empty-title">想从哪里开始？</h2>
    <p class="empty-sub">模型跑在你这台电脑上，对话也只留在这里。</p>

    <div class="prompt-grid">
      <button
        v-for="item in suggestions"
        :key="item"
        class="prompt-card"
        type="button"
        :disabled="!canCompose"
        :title="canCompose ? '填入输入框' : '连接好 Ollama 和模型后即可使用'"
        @click="store.useSuggestion(item)"
      >
        <svg class="prompt-chevron" viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
          <path
            d="M6 5l7 7-7 7"
            fill="none"
            stroke="currentColor"
            stroke-width="2.3"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
        <span class="prompt-text">{{ item }}</span>
      </button>
    </div>

    <p v-if="currentModel" class="empty-foot">
      当前模型 <code>{{ currentModel }}</code>
    </p>
  </section>
</template>
