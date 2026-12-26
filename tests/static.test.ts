import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../server/app';
import type { AppConfig } from '../server/config';

describe('production static assets', () => {
  it('revalidates index.html, caches hashed assets for a year and sets security headers', async () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'ollama-chat-static-'));
    const distDir = path.join(directory, 'dist');
    mkdirSync(path.join(distDir, 'assets'), { recursive: true });
    writeFileSync(path.join(distDir, 'index.html'), '<!doctype html><html><body><div id="app"></div></body></html>');
    writeFileSync(path.join(distDir, 'assets', 'index-abc123.js'), 'console.log("ok");');

    const config: AppConfig = {
      rootDir: process.cwd(),
      host: '127.0.0.1',
      port: 0,
      ollamaUrl: 'http://127.0.0.1:1',
      dataDir: path.join(directory, 'data'),
      dbPath: path.join(directory, 'data', 'chat.sqlite'),
      contextTokens: 4096,
      distDir,
    };
    const app = await buildApp({ config });
    await app.listen({ host: '127.0.0.1', port: 0 });
    const baseUrl = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;

    try {
      const indexResponse = await fetch(`${baseUrl}/`);
      expect(indexResponse.status).toBe(200);
      expect(await indexResponse.text()).toContain('<div id="app"></div>');
      expect(indexResponse.headers.get('cache-control')).toBe('no-cache, no-store, must-revalidate');
      expect(indexResponse.headers.get('x-content-type-options')).toBe('nosniff');
      expect(indexResponse.headers.get('content-security-policy')).toContain("default-src 'self'");
      expect(indexResponse.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
      expect(indexResponse.headers.get('referrer-policy')).toBe('no-referrer');
      expect(indexResponse.headers.get('x-frame-options')).toBe('DENY');

      const assetResponse = await fetch(`${baseUrl}/assets/index-abc123.js`);
      expect(assetResponse.status).toBe(200);
      expect(await assetResponse.text()).toContain('console.log');
      expect(assetResponse.headers.get('cache-control')).toBe(
        'public, max-age=31536000, immutable',
      );
      expect(assetResponse.headers.get('x-content-type-options')).toBe('nosniff');
    } finally {
      await app.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
