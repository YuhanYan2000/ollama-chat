import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface AppConfig {
  rootDir: string;
  host: string;
  port: number;
  ollamaUrl: string;
  dataDir: string;
  dbPath: string;
  contextTokens: number;
  distDir: string;
}

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function positiveInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) return fallback;
  return value;
}

function normalizeBaseUrl(raw: string | undefined): string {
  const value = raw?.trim() || 'http://127.0.0.1:11434';
  return value.replace(/\/+$/, '');
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const dataDir = env.OLLAMA_CHAT_DATA_DIR?.trim()
    ? path.resolve(env.OLLAMA_CHAT_DATA_DIR)
    : path.join(projectRoot, 'data');

  return {
    rootDir: projectRoot,
    host: '127.0.0.1',
    port: positiveInt(env.OLLAMA_CHAT_PORT, 3210, 1, 65535),
    ollamaUrl: normalizeBaseUrl(env.OLLAMA_CHAT_OLLAMA_URL),
    dataDir,
    dbPath: path.join(dataDir, 'chat.sqlite'),
    contextTokens: positiveInt(env.OLLAMA_CHAT_CONTEXT_TOKENS, 4096, 512, 1_000_000),
    distDir: path.join(projectRoot, 'dist'),
  };
}
