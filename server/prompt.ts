import type { Message, MessageImage } from '../shared/types';
import { AppError } from './errors';

export interface PromptMessage {
  role: 'user' | 'assistant';
  content: string;
  images?: MessageImage[];
}

export interface PromptSelection {
  messages: PromptMessage[];
  estimatedPromptTokens: number;
  omittedMessages: number;
  promptBudget: number;
}

export interface PromptCandidate {
  role: 'user' | 'assistant';
  content: string;
  status?: Message['status'];
  images?: MessageImage[];
}

const MESSAGE_OVERHEAD = 16;
const CJK_PATTERN = /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/u;

export function estimateTextTokens(text: string): number {
  let total = 0;
  for (const ch of text) {
    total += CJK_PATTERN.test(ch) ? 1.2 : 0.45;
  }
  return Math.ceil(total);
}

export function estimateMessageTokens(content: string): number {
  return estimateTextTokens(content) + MESSAGE_OVERHEAD;
}

/**
 * Measured against the bundled vision model: prompt_eval_count was 1296 for a
 * 1440×900 screenshot and 348 for a 390×844 screenshot. Scale by pixel area,
 * add a 10% margin plus a fixed per-image overhead.
 */
export function estimateImageTokens(image: Pick<MessageImage, 'width' | 'height'>): number {
  const area = Math.max(0, image.width) * Math.max(0, image.height);
  return Math.ceil((area / 1000) * 1.1) + 48;
}

function estimateCandidateTokens(message: PromptCandidate): number {
  return (
    estimateMessageTokens(message.content) +
    (message.images ?? []).reduce((sum, image) => sum + estimateImageTokens(image), 0)
  );
}

export function promptBudgetFor(contextTokens: number): number {
  return Math.floor(contextTokens * 0.65);
}

/**
 * The persisted history passed in should already include the new user message.
 * Failed/empty assistant placeholders are ignored; stopped partial replies are kept.
 */
export function buildPrompt(candidates: PromptCandidate[], contextTokens: number): PromptSelection {
  const eligible = candidates.filter((message) => {
    if (message.role === 'user') {
      return message.content.trim().length > 0 || (message.images?.length ?? 0) > 0;
    }
    if (message.status === 'complete' || message.status === 'stopped') {
      return message.content.trim().length > 0;
    }
    return false;
  });

  const promptBudget = promptBudgetFor(contextTokens);
  if (eligible.length === 0) {
    throw new AppError('VALIDATION_ERROR', 400, '没有可发送的消息。');
  }

  // Keep whole exchanges together: an assistant reply is never sent without the
  // user message it answered. A turn starts at a user message and includes the
  // assistant messages that follow it.
  const turns: PromptCandidate[][] = [];
  for (const message of eligible) {
    if (message.role === 'user') {
      turns.push([message]);
    } else if (turns.length > 0) {
      turns[turns.length - 1]!.push(message);
    }
  }

  const newestTurn = turns[turns.length - 1];
  if (!newestTurn) {
    throw new AppError('VALIDATION_ERROR', 400, '没有可发送的消息。');
  }
  const turnCost = (turn: PromptCandidate[]): number =>
    turn.reduce((sum, message) => sum + estimateCandidateTokens(message), 0);
  if (turnCost(newestTurn) > promptBudget) {
    throw new AppError(
      'CONTEXT_OVERFLOW',
      400,
      `这条消息或图片附件超出当前 ${contextTokens} token 上下文预算，请减少图片或缩短文字。`,
    );
  }

  const selectedTurns: PromptCandidate[][] = [];
  let rawEstimate = 0;
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    const turn = turns[index]!;
    const cost = turnCost(turn);
    if (rawEstimate + cost > promptBudget) break;
    rawEstimate += cost;
    selectedTurns.push(turn);
  }
  const selected = selectedTurns.reverse().flat();
  const merged: PromptMessage[] = [];
  for (const message of selected) {
    const previous = merged[merged.length - 1];
    const images = message.images ?? [];
    if (previous && previous.role === message.role) {
      if (message.content) {
        previous.content = previous.content
          ? `${previous.content}\n\n${message.content}`
          : message.content;
      }
      if (images.length > 0) {
        previous.images = [...(previous.images ?? []), ...images];
      }
    } else {
      merged.push(
        images.length > 0
          ? { role: message.role, content: message.content, images }
          : { role: message.role, content: message.content },
      );
    }
  }

  const estimatedPromptTokens = merged.reduce(
    (sum, message) =>
      sum +
      estimateMessageTokens(message.content) +
      (message.images ?? []).reduce((imageSum, image) => imageSum + estimateImageTokens(image), 0),
    0,
  );

  return {
    messages: merged,
    estimatedPromptTokens,
    omittedMessages: eligible.length - selected.length,
    promptBudget,
  };
}

export function outputBudgetFor(contextTokens: number, estimatedPromptTokens: number): number {
  return Math.max(128, contextTokens - estimatedPromptTokens - 64);
}
