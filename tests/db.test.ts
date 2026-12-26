import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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

  it('migrates a v1 database in place and preserves existing messages', () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'ollama-chat-legacy-'));
    directories.push(directory);
    const dbPath = path.join(directory, 'chat.sqlite');
    const legacy = new DatabaseSync(dbPath);
    legacy.exec(`
      CREATE TABLE conversations (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        model TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
        content TEXT NOT NULL,
        status TEXT NOT NULL,
        meta_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );
      PRAGMA user_version = 1;
      INSERT INTO conversations VALUES ('legacy', '旧对话', 'm', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
      INSERT INTO messages (conversation_id, role, content, status, meta_json, created_at)
        VALUES ('legacy', 'user', '旧消息', 'complete', '{}', '2026-01-01T00:00:00.000Z');
    `);
    legacy.close();

    const migrated = new ChatDatabase(dbPath);
    const detail = migrated.getConversation('legacy');
    expect(detail?.conversation.title).toBe('旧对话');
    expect(detail?.messages).toHaveLength(1);
    expect(detail?.messages[0]?.content).toBe('旧消息');
    expect(detail?.messages[0]?.images).toEqual([]);
    const image = { mimeType: 'image/png' as const, data: 'AAAA', width: 1, height: 1, sizeBytes: 3, name: 'x.png' };
    const appended = migrated.appendUserMessage('legacy', '带图追问', [image]);
    expect(appended.message.images).toEqual([image]);
    migrated.close();

    const inspect = new DatabaseSync(dbPath);
    const columns = inspect.prepare('PRAGMA table_info(messages)').all() as Array<{ name: string }>;
    expect(columns.some((column) => column.name === 'images_json')).toBe(true);
    const version = inspect.prepare('PRAGMA user_version').get() as { user_version: number };
    expect(version.user_version).toBe(2);
    inspect.close();
  });

  it('titles an image-only first message and previews it as [图片]', () => {
    const db = new ChatDatabase(':memory:');
    const conversation = db.createConversation('m');
    const image = { mimeType: 'image/png' as const, data: 'AAAA', width: 1, height: 1, sizeBytes: 3 };
    const appended = db.appendUserMessage(conversation.id, '', [image]);
    expect(appended.conversation.title).toBe('图片对话');
    expect(appended.message.content).toBe('');
    expect(appended.message.images).toEqual([image]);
    expect(db.listConversations()[0]?.preview).toBe('[图片]');
    db.close();
  });
});
