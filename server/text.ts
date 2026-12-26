export function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

export function truncateChars(value: string, max: number): string {
  const chars = Array.from(value);
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : value;
}

export function deriveTitle(content: string): string {
  const clean = collapseWhitespace(content);
  if (!clean) return '新对话';
  return truncateChars(clean, 24);
}

export function makePreview(content: string): string {
  return truncateChars(collapseWhitespace(content), 90);
}
