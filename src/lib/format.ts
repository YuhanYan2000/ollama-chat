import type { ConversationSummary, ModelInfo } from '../../shared/types';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function modelSpec(model: ModelInfo | undefined): string {
  if (!model) return '';
  return [model.parameterSize, model.quantization].filter(Boolean).join(' · ');
}

export function modelSize(model: ModelInfo | undefined): string {
  return model ? formatBytes(model.sizeBytes) : '';
}

export function friendlyModelName(name: string): string {
  if (!name) return '';
  const separator = name.indexOf(':');
  if (separator <= 0) return name;
  const family = name.slice(0, separator);
  const tag = name.slice(separator + 1);
  const parts = tag.split('-');
  const size = parts[0] ?? '';
  const active = parts[1] ?? '';
  if (/^\d+(?:\.\d+)?b$/i.test(size) && /^a\d+(?:\.\d+)?b$/i.test(active)) {
    return `${family[0]!.toUpperCase()}${family.slice(1)}-${size.toUpperCase()}-${active.toUpperCase()}`;
  }
  return name;
}

export function startOfLocalDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function dayBucket(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '更早';
  const diffDays = Math.round((startOfLocalDay(now) - startOfLocalDay(date)) / 86_400_000);
  if (diffDays <= 0) return '今天';
  if (diffDays === 1) return '昨天';
  if (diffDays < 7) return '最近 7 天';
  return '更早';
}

const GROUP_ORDER = ['今天', '昨天', '最近 7 天', '更早'];

export function groupConversations(
  items: ConversationSummary[],
  now: Date = new Date(),
): Array<{ label: string; items: ConversationSummary[] }> {
  const buckets = new Map<string, ConversationSummary[]>();
  for (const item of items) {
    const label = dayBucket(item.updatedAt, now);
    const bucket = buckets.get(label);
    if (bucket) bucket.push(item);
    else buckets.set(label, [item]);
  }
  return GROUP_ORDER.filter((label) => buckets.has(label)).map((label) => ({
    label,
    items: buckets.get(label)!,
  }));
}

export function formatClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }).format(
    date,
  );
}

export function formatSeconds(milliseconds: number | undefined): string {
  if (!milliseconds || milliseconds <= 0) return '';
  return `${(milliseconds / 1000).toFixed(1)} 秒`;
}

export function friendlyError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return '出了点问题，请稍后重试。';
}
