import { describe, expect, it } from 'vitest';
import { AppError } from '../server/errors';
import {
  buildPrompt,
  estimateImageTokens,
  estimateMessageTokens,
  estimateTextTokens,
  outputBudgetFor,
  promptBudgetFor,
  type PromptCandidate,
} from '../server/prompt';

describe('token estimation', () => {
  it('counts CJK characters more heavily than ASCII and rounds up', () => {
    expect(estimateTextTokens('你好')).toBe(3);
    expect(estimateTextTokens('hello')).toBe(3);
    expect(estimateMessageTokens('hi')).toBe(17);
  });

  it('reserves 65 percent of the context for the prompt', () => {
    expect(promptBudgetFor(4096)).toBe(2662);
    expect(promptBudgetFor(1024)).toBe(665);
  });

  it('keeps a minimum output budget', () => {
    expect(outputBudgetFor(4096, 2500)).toBe(1532);
    expect(outputBudgetFor(1024, 660)).toBe(300);
  });

  it('estimates image tokens from pixel area with a safety margin', () => {
    expect(estimateImageTokens({ width: 1440, height: 900 })).toBeGreaterThan(1296);
    expect(estimateImageTokens({ width: 390, height: 844 })).toBeGreaterThan(348);
    expect(estimateImageTokens({ width: 390, height: 844 })).toBeLessThan(
      estimateImageTokens({ width: 1440, height: 900 }),
    );
  });
});

describe('buildPrompt', () => {
  it('ignores error placeholders and keeps stopped partial replies', () => {
    const candidates: PromptCandidate[] = [
      { role: 'user', content: '第一问', status: 'complete' },
      { role: 'assistant', content: '出错了', status: 'error' },
      { role: 'user', content: '第二问', status: 'complete' },
      { role: 'assistant', content: '半截回答', status: 'stopped' },
      { role: 'assistant', content: '', status: 'interrupted' },
    ];
    const result = buildPrompt(candidates, 4096);
    expect(result.messages).toEqual([
      { role: 'user', content: '第一问\n\n第二问' },
      { role: 'assistant', content: '半截回答' },
    ]);
    expect(result.omittedMessages).toBe(0);
    expect(result.estimatedPromptTokens).toBeGreaterThan(0);
  });

  it('drops the oldest complete exchanges instead of leaving orphaned answers', () => {
    const candidates: PromptCandidate[] = [
      { role: 'user', content: 'a'.repeat(500), status: 'complete' },
      { role: 'assistant', content: 'b'.repeat(500), status: 'complete' },
      { role: 'user', content: 'c'.repeat(500), status: 'complete' },
      { role: 'assistant', content: 'd'.repeat(500), status: 'complete' },
      { role: 'user', content: 'e'.repeat(100), status: 'complete' },
    ];
    const result = buildPrompt(candidates, 1024);
    expect(result.messages).toEqual([
      { role: 'user', content: 'c'.repeat(500) },
      { role: 'assistant', content: 'd'.repeat(500) },
      { role: 'user', content: 'e'.repeat(100) },
    ]);
    expect(result.omittedMessages).toBe(2);
    expect(result.estimatedPromptTokens).toBeLessThanOrEqual(result.promptBudget);
  });

  it('never includes a partial older turn', () => {
    const candidates: PromptCandidate[] = [
      { role: 'user', content: 'u'.repeat(700), status: 'complete' },
      { role: 'assistant', content: 'a'.repeat(700), status: 'complete' },
      { role: 'user', content: 'next', status: 'complete' },
    ];
    const result = buildPrompt(candidates, 1024);
    expect(result.messages).toEqual([{ role: 'user', content: 'next' }]);
    expect(result.omittedMessages).toBe(2);
  });

  it('throws CONTEXT_OVERFLOW when the new message alone cannot fit', () => {
    const candidates: PromptCandidate[] = [
      { role: 'user', content: 'x'.repeat(2000), status: 'complete' },
    ];
    try {
      buildPrompt(candidates, 1024);
      expect.unreachable('buildPrompt should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('CONTEXT_OVERFLOW');
      expect((error as AppError).statusCode).toBe(400);
    }
  });

  it('merges consecutive user messages when an assistant error was removed', () => {
    const result = buildPrompt(
      [
        { role: 'user', content: '一', status: 'complete' },
        { role: 'assistant', content: '', status: 'error' },
        { role: 'user', content: '二', status: 'complete' },
      ],
      4096,
    );
    expect(result.messages).toEqual([{ role: 'user', content: '一\n\n二' }]);
  });

  it('keeps image-only messages and merges their images across consecutive user entries', () => {
    const image = (name: string) => ({
      mimeType: 'image/png' as const,
      data: `data-${name}`,
      width: 10,
      height: 10,
      sizeBytes: 1,
      name,
    });
    const withImage = buildPrompt(
      [
        { role: 'user', content: '', status: 'complete', images: [image('a')] },
      ],
      4096,
    );
    expect(withImage.messages).toEqual([
      { role: 'user', content: '', images: [image('a')] },
    ]);
    expect(withImage.estimatedPromptTokens).toBeGreaterThan(estimateMessageTokens(''));

    const merged = buildPrompt(
      [
        { role: 'user', content: '看这张', status: 'complete', images: [image('a')] },
        { role: 'assistant', content: '', status: 'error' },
        { role: 'user', content: '', status: 'complete', images: [image('b')] },
      ],
      4096,
    );
    expect(merged.messages).toEqual([
      { role: 'user', content: '看这张', images: [image('a'), image('b')] },
    ]);
  });

  it('rejects an image payload that exceeds the newest-turn budget', () => {
    const huge = {
      mimeType: 'image/png' as const,
      data: 'AAAA',
      width: 1000,
      height: 1000,
      sizeBytes: 3,
    };
    expect(() =>
      buildPrompt([{ role: 'user', content: '图', status: 'complete', images: [huge] }], 1024),
    ).toThrowError(/1024/);
  });
});
