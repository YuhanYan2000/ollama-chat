// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { renderMarkdown, wrapHighlightedLines } from '../src/lib/markdown';

describe('renderMarkdown', () => {
  it('renders markdown and highlighted code with a copy button', () => {
    const html = renderMarkdown('**你好**\n\n```js\nconst answer = 42;\n```');
    expect(html).toContain('<strong>你好</strong>');
    expect(html).toContain('class="code-block"');
    expect(html).toContain('class="code-copy"');
    expect(html).toContain('language-js');
    expect(html).toContain('hljs-keyword');
  });

  it('never lets raw HTML or event handlers through', () => {
    const html = renderMarkdown(
      'hello <img src="x" onerror="window.__pwned=1"> <script>window.__pwned=2</script>',
    );
    const container = document.createElement('div');
    container.innerHTML = html;
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('[onerror]')).toBeNull();
    expect(container.textContent).toContain('<img src="x"');
    expect(html).toContain('&lt;script&gt;');
  });

  it('strips javascript links', () => {
    const html = renderMarkdown('[bad](javascript:alert(1)) [good](https://example.com)');
    const container = document.createElement('div');
    container.innerHTML = html;
    const anchors = Array.from(container.querySelectorAll('a'));
    expect(anchors).toHaveLength(1);
    expect(anchors[0]?.getAttribute('href')).toBe('https://example.com');
    expect(anchors[0]?.getAttribute('target')).toBe('_blank');
    expect(anchors[0]?.getAttribute('rel')).toBe('noopener noreferrer nofollow');
    expect(container.querySelector('a[href^="javascript:"]')).toBeNull();
  });

  it('escapes unknown-language code', () => {
    const html = renderMarkdown('```unknown\n<b>not html</b>\n```');
    expect(html).toContain('&lt;b&gt;not html&lt;/b&gt;');
    expect(html).not.toContain('<b>not html</b>');
    expect(html).toContain('code-lang">unknown');
  });

  it('renders Relay code headers with language labels, copy icon and numbered lines', () => {
    const html = renderMarkdown('```ts\nconst a = 1;\n\nconst b = 2;\n```');
    const container = document.createElement('div');
    container.innerHTML = html;
    expect(container.querySelector('.code-lang')?.textContent).toBe('TypeScript');
    expect(container.querySelector('.code-icon')).not.toBeNull();
    expect(container.querySelector('.code-copy .copy-label')?.textContent).toBe('复制代码');
    expect(container.querySelector('.code-copy svg')).not.toBeNull();
    const lines = Array.from(container.querySelectorAll('.code-line')).map((line) => line.textContent);
    expect(lines).toEqual(['const a = 1;', '', 'const b = 2;']);
    expect(container.querySelector('code')?.textContent).not.toContain('复制代码');
  });

  it('keeps syntax spans open across wrapped code lines', () => {
    expect(wrapHighlightedLines('<span class="hljs-string">one\ntwo</span>')).toBe(
      '<span class="code-line"><span class="hljs-string">one</span></span><span class="code-line"><span class="hljs-string">two</span></span>',
    );
  });
});
