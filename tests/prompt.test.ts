import { describe, expect, it } from 'vitest';
import { AppError } from '../server/errors';
import {
  buildPrompt,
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
});
