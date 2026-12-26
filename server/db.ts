import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type {
  ConversationDetail,
  ConversationSummary,
  Message,
  MessageImage,
  MessageMeta,
  MessageStatus,
  Role,
} from '../shared/types';
import { deriveTitle, makePreview } from './text';

const DEFAULT_TITLE = '新对话';

type DbRow = Record<string, unknown>;

function asNumber(value: unknown): number {
  return typeof value === 'bigint' ? Number(value) : Number(value ?? 0);
}

function asString(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

function parseMeta(raw: unknown): MessageMeta {
  if (typeof raw !== 'string' || !raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as MessageMeta) : {};
  } catch {
    return {};
  }
}

function parseImages(raw: unknown): MessageImage[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MessageImage[]) : [];
  } catch {
    return [];
  }
}

function rowToMessage(row: DbRow): Message {
  return {
    id: asNumber(row.id),
    conversationId: asString(row.conversation_id),
    role: asString(row.role) as Role,
    content: asString(row.content),
    status: asString(row.status) as MessageStatus,
    meta: parseMeta(row.meta_json),
    images: parseImages(row.images_json),
    createdAt: asString(row.created_at),
  };
}

function rowToSummary(row: DbRow): ConversationSummary {
  return {
    id: asString(row.id),
    title: asString(row.title),
    model: asString(row.model),
    createdAt: asString(row.created_at),
    updatedAt: asString(row.updated_at),
    messageCount: asNumber(row.message_count),
    preview: makePreview(asString(row.preview)),
  };
}

const SUMMARY_SELECT = `
  SELECT c.id, c.title, c.model, c.created_at, c.updated_at,
    (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count,
    COALESCE((
      SELECT CASE
        WHEN m.content <> '' THEN m.content
        WHEN m.images_json <> '[]' THEN '[图片]'
        ELSE ''
      END
      FROM messages m
      WHERE m.conversation_id = c.id AND (m.content <> '' OR m.images_json <> '[]')
      ORDER BY m.id DESC LIMIT 1
    ), '') AS preview
  FROM conversations c
`;

export interface AppendUserResult {
  message: Message;
  conversation: ConversationSummary;
}

export interface FinishAssistantResult {
  message: Message;
  conversation: ConversationSummary;
}

export class ChatDatabase {
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA foreign_keys = ON;');
    if (dbPath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;');
      this.db.exec('PRAGMA synchronous = NORMAL;');
    }
    this.migrate();
    this.markOrphanedStreaming();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        model TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
        content TEXT NOT NULL,
        status TEXT NOT NULL,
        meta_json TEXT NOT NULL DEFAULT '{}',
        images_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_messages_conversation
        ON messages(conversation_id, id);
      CREATE INDEX IF NOT EXISTS idx_conversations_updated
        ON conversations(updated_at DESC);
    `);
    const columns = this.db.prepare('PRAGMA table_info(messages)').all() as DbRow[];
    if (!columns.some((column) => asString(column.name) === 'images_json')) {
      this.db.exec("ALTER TABLE messages ADD COLUMN images_json TEXT NOT NULL DEFAULT '[]';");
    }
    this.db.exec('PRAGMA user_version = 2;');
  }

  private transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const result = fn();
      this.db.exec('COMMIT;');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }
  }

  private getSummaryRow(id: string): DbRow | undefined {
    return this.db.prepare(`${SUMMARY_SELECT} WHERE c.id = ?`).get(id) as DbRow | undefined;
  }

  private requireSummary(id: string): ConversationSummary {
    const row = this.getSummaryRow(id);
    if (!row) throw new Error(`Conversation ${id} not found`);
    return rowToSummary(row);
  }

  private getMessageRow(id: number): DbRow | undefined {
    return this.db.prepare('SELECT * FROM messages WHERE id = ?').get(id) as DbRow | undefined;
  }

  listConversations(): ConversationSummary[] {
    const rows = this.db
      .prepare(`${SUMMARY_SELECT} ORDER BY c.updated_at DESC, c.rowid DESC`)
      .all() as DbRow[];
    return rows.map(rowToSummary);
  }

  getConversation(id: string): ConversationDetail | null {
    const row = this.getSummaryRow(id);
    if (!row) return null;
    const messages = this.db
      .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id ASC')
      .all(id) as DbRow[];
    return {
      conversation: rowToSummary(row),
      messages: messages.map(rowToMessage),
    };
  }

  createConversation(model: string): ConversationSummary {
    const id = randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        'INSERT INTO conversations (id, title, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(id, DEFAULT_TITLE, model, now, now);
    return this.requireSummary(id);
  }

  updateConversation(id: string, patch: { title?: string; model?: string }): ConversationSummary | null {
    const sets: string[] = [];
    const params: string[] = [];
    if (patch.title !== undefined) {
      sets.push('title = ?');
      params.push(patch.title);
    }
    if (patch.model !== undefined) {
      sets.push('model = ?');
      params.push(patch.model);
    }
    if (sets.length === 0) return this.getSummaryRow(id) ? this.requireSummary(id) : null;
    const info = this.db
      .prepare(`UPDATE conversations SET ${sets.join(', ')} WHERE id = ?`)
      .run(...params, id);
    if (Number(info.changes) === 0) return null;
    return this.requireSummary(id);
  }

  deleteConversation(id: string): boolean {
    const info = this.db.prepare('DELETE FROM conversations WHERE id = ?').run(id);
    return Number(info.changes) > 0;
  }

  appendUserMessage(
    conversationId: string,
    content: string,
    images: MessageImage[] = [],
  ): AppendUserResult {
    return this.transaction(() => {
      const current = this.getSummaryRow(conversationId);
      if (!current) throw new Error(`Conversation ${conversationId} not found`);
      const now = new Date().toISOString();
      const info = this.db
        .prepare(
          "INSERT INTO messages (conversation_id, role, content, status, meta_json, images_json, created_at) VALUES (?, 'user', ?, 'complete', '{}', ?, ?)",
        )
        .run(conversationId, content, JSON.stringify(images), now);
      const messageId = asNumber(info.lastInsertRowid);
      if (asString(current.title) === DEFAULT_TITLE) {
        const title = content.trim()
          ? deriveTitle(content)
          : images.length > 0
            ? '图片对话'
            : DEFAULT_TITLE;
        this.db
          .prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?')
          .run(title, now, conversationId);
      } else {
        this.db
          .prepare('UPDATE conversations SET updated_at = ? WHERE id = ?')
          .run(now, conversationId);
      }
      return {
        message: rowToMessage(this.getMessageRow(messageId) as DbRow),
        conversation: this.requireSummary(conversationId),
      };
    });
  }

  createAssistantMessage(conversationId: string, meta: MessageMeta): Message {
    return this.transaction(() => {
      const now = new Date().toISOString();
      const info = this.db
        .prepare(
          "INSERT INTO messages (conversation_id, role, content, status, meta_json, created_at) VALUES (?, 'assistant', '', 'streaming', ?, ?)",
        )
        .run(conversationId, JSON.stringify(meta), now);
      const messageId = asNumber(info.lastInsertRowid);
      this.db
        .prepare('UPDATE conversations SET updated_at = ? WHERE id = ?')
        .run(now, conversationId);
      return rowToMessage(this.getMessageRow(messageId) as DbRow);
    });
  }

  updateAssistantPartial(messageId: number, content: string): void {
    this.db
      .prepare("UPDATE messages SET content = ? WHERE id = ? AND status = 'streaming'")
      .run(content, messageId);
  }

  finishAssistantMessage(
    messageId: number,
    patch: { content: string; status: MessageStatus; meta: MessageMeta },
  ): FinishAssistantResult {
    return this.transaction(() => {
      const existing = this.getMessageRow(messageId);
      if (!existing) throw new Error(`Message ${messageId} not found`);
      const conversationId = asString(existing.conversation_id);
      const now = new Date().toISOString();
      this.db
        .prepare('UPDATE messages SET content = ?, status = ?, meta_json = ? WHERE id = ?')
        .run(patch.content, patch.status, JSON.stringify(patch.meta), messageId);
      this.db
        .prepare('UPDATE conversations SET updated_at = ? WHERE id = ?')
        .run(now, conversationId);
      return {
        message: rowToMessage(this.getMessageRow(messageId) as DbRow),
        conversation: this.requireSummary(conversationId),
      };
    });
  }

  deleteLastAssistant(conversationId: string): boolean {
    const last = this.db
      .prepare('SELECT id, role FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 1')
      .get(conversationId) as DbRow | undefined;
    if (!last || asString(last.role) !== 'assistant') return false;
    const info = this.db.prepare('DELETE FROM messages WHERE id = ?').run(asNumber(last.id));
    return Number(info.changes) > 0;
  }

  private markOrphanedStreaming(): void {
    const rows = this.db
      .prepare("SELECT id, meta_json FROM messages WHERE status = 'streaming'")
      .all() as DbRow[];
    if (rows.length === 0) return;
    const update = this.db.prepare(
      "UPDATE messages SET status = 'interrupted', meta_json = ? WHERE id = ?",
    );
    this.transaction(() => {
      for (const row of rows) {
        const meta = parseMeta(row.meta_json);
        meta.error = { code: 'INTERRUPTED', message: '服务重启，生成已中断。' };
        update.run(JSON.stringify(meta), asNumber(row.id));
      }
    });
  }

  close(): void {
    this.db.close();
  }
}
