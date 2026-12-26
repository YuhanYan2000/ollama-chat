// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { friendlyModelName } from '../src/lib/format';
import { PALETTES, chat, initTheme, setPalette, toggleTheme } from '../src/store';

describe('Relay theme defaults', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-design');
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-palette');
  });

  it('starts with the light Relay theme and #3666FA blue accent', () => {
    initTheme();
    expect(chat.theme).toBe('light');
    expect(chat.palette).toBe('blue');
    expect(document.documentElement.dataset.design).toBe('relay');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.dataset.palette).toBe('blue');
    expect(PALETTES.find((palette) => palette.id === 'blue')?.light).toBe('#3666FA');
    expect(PALETTES.map((palette) => palette.name)).toEqual(['澄蓝', '余烬', '松石', '鸢尾']);
  });

  it('keeps all four accents and remembers explicit mode and palette choices', () => {
    initTheme();
    toggleTheme();
    setPalette('lake');
    expect(chat.theme).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.dataset.palette).toBe('lake');
    expect(localStorage.getItem('ollama-chat:relay-theme')).toBe('dark');
    expect(localStorage.getItem('ollama-chat:relay-palette')).toBe('lake');
    initTheme();
    expect(chat.theme).toBe('dark');
    expect(chat.palette).toBe('lake');
    setPalette('iris');
    expect(chat.palette).toBe('iris');
    toggleTheme();
    expect(chat.theme).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
  });
});

describe('friendly model names', () => {
  it('shortens Qwen tags for author labels but keeps other names intact', () => {
    expect(friendlyModelName('qwen4:35b-a3b-q4_K_M')).toBe('Qwen4-35B-A3B');
    expect(friendlyModelName('qwen3:8b')).toBe('qwen3:8b');
    expect(friendlyModelName('llama3.2:latest')).toBe('llama3.2:latest');
    expect(friendlyModelName('')).toBe('');
  });
});
