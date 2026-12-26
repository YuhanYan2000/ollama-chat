<script setup lang="ts">
import { computed, ref } from 'vue';
import { copyText } from '../lib/clipboard';
import { renderMarkdown } from '../lib/markdown';

const props = withDefaults(
  defineProps<{
    source: string;
    streaming?: boolean;
  }>(),
  { streaming: false },
);

const html = computed(() => renderMarkdown(props.source));
const root = ref<HTMLElement | null>(null);
const resetTimers = new WeakMap<HTMLButtonElement, ReturnType<typeof setTimeout>>();

async function onClick(event: MouseEvent): Promise<void> {
  const target = event.target instanceof Element ? event.target : null;
  const button = target?.closest<HTMLButtonElement>('.code-copy');
  if (!button || !root.value?.contains(button)) return;
  const code = button.closest('.code-block')?.querySelector('code');
  if (!code) return;
  const lines = Array.from(code.querySelectorAll('.code-line'));
  const text = lines.length
    ? lines.map((line) => line.textContent ?? '').join('\n')
    : (code.textContent ?? '');
  const ok = await copyText(text);
  const label = button.querySelector<HTMLElement>('.copy-label');
  if (label) label.textContent = ok ? '已复制' : '复制失败';
  const previous = resetTimers.get(button);
  if (previous) clearTimeout(previous);
  resetTimers.set(
    button,
    setTimeout(() => {
      if (button.isConnected && label) label.textContent = '复制代码';
      resetTimers.delete(button);
    }, 1600),
  );
}
</script>

<template>
  <div
    ref="root"
    class="markdown"
    :class="{ 'is-streaming': streaming }"
    @click="onClick"
    v-html="html"
  ></div>
</template>
