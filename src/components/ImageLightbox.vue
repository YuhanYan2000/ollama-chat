<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { imageDataUrl } from '../../shared/images';
import type { MessageImage } from '../../shared/types';
import { formatBytes } from '../lib/format';

defineProps<{
  image: MessageImage;
}>();

const emit = defineEmits<{
  close: [];
}>();

const closeButton = ref<HTMLButtonElement | null>(null);
let previousFocus: HTMLElement | null = null;

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  event.stopPropagation();
  emit('close');
}

onMounted(async () => {
  previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  window.addEventListener('keydown', onKeydown, true);
  await nextTick();
  closeButton.value?.focus();
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown, true);
  previousFocus?.focus?.();
});
</script>

<template>
  <Teleport to="body">
    <div
      class="image-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label="图片预览"
      @click.self="emit('close')"
    >
      <figure class="image-lightbox-panel">
        <img class="image-lightbox-img" :src="imageDataUrl(image)" :alt="image.name || '图片预览'" />
        <figcaption class="image-lightbox-bar">
          <span class="image-lightbox-name">{{ image.name || '图片' }}</span>
          <span class="image-lightbox-meta">
            {{ image.width }} × {{ image.height }} · {{ formatBytes(image.sizeBytes) }}
          </span>
          <button
            ref="closeButton"
            class="image-lightbox-close"
            type="button"
            aria-label="关闭图片预览"
            title="关闭 (Esc)"
            @click="emit('close')"
          >
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path
                d="M6 6l12 12M18 6 6 18"
                fill="none"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linecap="round"
              />
            </svg>
          </button>
        </figcaption>
      </figure>
    </div>
  </Teleport>
</template>
