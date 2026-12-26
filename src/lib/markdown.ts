import DOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/common';
import MarkdownIt from 'markdown-it';

const CODE_ICON =
  '<svg class="code-icon" viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path d="M8 7l-5 5 5 5m8-10 5 5-5 5M14 4l-4 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const COPY_ICON =
  '<svg class="copy-icon" viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M9 9h12v12H9zM15 6V3H3v12h3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const LANGUAGE_LABELS: Record<string, string> = {
  js: 'JavaScript',
  javascript: 'JavaScript',
  ts: 'TypeScript',
  typescript: 'TypeScript',
  tsx: 'TSX',
  jsx: 'JSX',
  vue: 'Vue',
  py: 'Python',
  python: 'Python',
  sh: 'Shell',
  bash: 'Shell',
  shell: 'Shell',
  zsh: 'Shell',
  css: 'CSS',
  scss: 'SCSS',
  html: 'HTML',
  xml: 'XML',
  json: 'JSON',
  sql: 'SQL',
  md: 'Markdown',
  markdown: 'Markdown',
  yaml: 'YAML',
  yml: 'YAML',
  rust: 'Rust',
  go: 'Go',
  java: 'Java',
  c: 'C',
  cpp: 'C++',
  csharp: 'C#',
};

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: false,
  typographer: false,
});

const defaultLinkOpen = md.renderer.rules.link_open;
md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  tokens[idx]?.attrSet('target', '_blank');
  tokens[idx]?.attrSet('rel', 'noopener noreferrer nofollow');
  return defaultLinkOpen
    ? defaultLinkOpen(tokens, idx, options, env, self)
    : self.renderToken(tokens, idx, options);
};

/**
 * Splits already highlighted HTML into visual lines while keeping highlight.js
 * spans open across line boundaries. The resulting line wrappers let CSS render
 * line numbers with counters; the counters are pseudo-elements and never end up
 * in copied text.
 */
export function wrapHighlightedLines(html: string): string {
  const normalized = html.replace(/\r\n?/g, '\n');
  const lines: string[] = [];
  const openTags: string[] = [];
  let current = '';

  const appendText = (text: string): void => {
    let start = 0;
    let newlineIndex = text.indexOf('\n');
    while (newlineIndex >= 0) {
      current += text.slice(start, newlineIndex);
      current += '</span>'.repeat(openTags.length);
      lines.push(current);
      current = openTags.join('');
      start = newlineIndex + 1;
      newlineIndex = text.indexOf('\n', start);
    }
    current += text.slice(start);
  };

  let index = 0;
  while (index < normalized.length) {
    const nextTag = normalized.indexOf('<', index);
    if (nextTag < 0) {
      appendText(normalized.slice(index));
      break;
    }
    if (nextTag > index) appendText(normalized.slice(index, nextTag));
    const tagEnd = normalized.indexOf('>', nextTag);
    if (tagEnd < 0) {
      appendText(normalized.slice(nextTag));
      break;
    }
    const tag = normalized.slice(nextTag, tagEnd + 1);
    if (tag.startsWith('</')) {
      if (openTags.length > 0) openTags.pop();
      current += tag;
    } else {
      current += tag;
      if (!tag.endsWith('/>')) openTags.push(tag);
    }
    index = tagEnd + 1;
  }
  lines.push(current);
  return lines.map((line) => `<span class="code-line">${line}</span>`).join('');
}

md.renderer.rules.fence = (tokens, idx) => {
  const token = tokens[idx];
  if (!token) return '';
  const info = token.info.trim();
  const language = info.split(/\s+/)[0] ?? '';
  const displayLanguage = LANGUAGE_LABELS[language.toLowerCase()] ?? language ?? 'text';
  const escapedLanguage = md.utils.escapeHtml(displayLanguage || 'text');
  let highlighted: string;
  let languageClass = '';
  const source = token.content.endsWith('\n') ? token.content.slice(0, -1) : token.content;
  if (language && hljs.getLanguage(language)) {
    try {
      highlighted = hljs.highlight(source.replace(/\r\n?/g, '\n'), {
        language,
        ignoreIllegals: true,
      }).value;
      languageClass = ` language-${md.utils.escapeHtml(language)}`;
    } catch {
      highlighted = md.utils.escapeHtml(source);
    }
  } else {
    highlighted = md.utils.escapeHtml(source);
  }
  return [
    '<div class="code-block">',
    '<div class="code-head">',
    CODE_ICON,
    `<span class="code-lang">${escapedLanguage}</span>`,
    `<button class="code-copy" type="button" aria-label="复制代码">${COPY_ICON}<span class="copy-label">复制代码</span></button>`,
    '</div>',
    `<pre><code class="hljs${languageClass}">${wrapHighlightedLines(highlighted)}</code></pre>`,
    '</div>',
  ].join('');
};

export function renderMarkdown(source: string): string {
  const html = md.render(source);
  return DOMPurify.sanitize(html, { ADD_ATTR: ['target'] });
}

export const __testing = { md };
