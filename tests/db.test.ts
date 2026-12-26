import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ChatDatabase } from '../server/db';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('ChatDatabase', () => {
  it('turns orphaned streaming replies into interrupted ones after a restart', () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'ollama-chat-db-'));
    directories.push(directory);
    const dbPath = path.join(directory, 'chat.sqlite');

    const first = new ChatDatabase(dbPath);
    const conversation = first.createConversation('qwen4:35b-a3b-q4_K_M');
    first.appendUserMessage(conversation.id, '你好');
    const assistant = first.createAssistantMessage(conversation.id, {
      model: conversation.model,
    });
    first.updateAssistantPartial(assistant.id, '写到一半');
    first.close();

    const second = new ChatDatabase(dbPath);
    const reloaded = second.getConversation(conversation.id);
    expect(reloaded?.messages).toHaveLength(2);
    expect(reloaded?.messages[1]?.status).toBe('interrupted');
    expect(reloaded?.messages[1]?.content).toBe('写到一半');
    expect(reloaded?.messages[1]?.meta.error?.code).toBe('INTERRUPTED');
    second.close();
  });

  it('auto-titles from the first user message and cascades deletes', () => {
    const db = new ChatDatabase(':memory:');
    const conversation = db.createConversation('m');
    expect(conversation.title).toBe('新对话');
    const appended = db.appendUserMessage(conversation.id, '  给周报\n润色一下  ');
    expect(appended.conversation.title).toBe('给周报 润色一下');
    db.createAssistantMessage(conversation.id, {});
    expect(db.getConversation(conversation.id)?.messages).toHaveLength(2);
    expect(db.deleteConversation(conversation.id)).toBe(true);
    expect(db.getConversation(conversation.id)).toBeNull();
    db.close();
  });
});
