<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import * as store from '../store';

const state = store.chat;
const confirmButton = ref<HTMLButtonElement | null>(null);
let previousFocus: HTMLElement | null = null;

watch(
  () => state.confirm,
  async (current, previous) => {
    if (current) {
      previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      await nextTick();
      confirmButton.value?.focus();
    } else if (previous) {
      previousFocus?.focus?.();
      previousFocus = null;
    }
  },
);
</script>

<template>
  <Transition name="dialog">
    <div
      v-if="state.confirm"
      class="dialog-layer"
      @click.self="store.cancelConfirm()"
      @keydown.esc.stop.prevent="store.cancelConfirm()"
    >
      <div
        class="dialog-panel"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-description"
      >
        <div class="dialog-mark" aria-hidden="true">
          <svg viewBox="0 0 20 20" width="20" height="20">
            <path
              d="M4 6h12M8 6V4.5h4V6m-6.5 0 .6 9.2a1 1 0 0 0 1 .9h5.8a1 1 0 0 0 1-.9l.6-9.2M8.4 9v4.4m3.2-4.4v4.4"
              fill="none"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </div>
        <h2 id="confirm-title" class="dialog-title">{{ state.confirm.title }}</h2>
        <p id="confirm-description" class="dialog-text">{{ state.confirm.message }}</p>
        <div class="dialog-actions">
          <button class="button button-ghost" type="button" @click="store.cancelConfirm()">取消</button>
          <button
            ref="confirmButton"
            class="button button-danger"
            type="button"
            @click="store.acceptConfirm()"
          >
            {{ state.confirm.confirmLabel }}
          </button>
        </div>
      </div>
    </div>
  </Transition>
</template>
