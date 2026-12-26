import { buildApp } from './app';
import { loadConfig } from './config';

const config = loadConfig();
const app = await buildApp({ config });

try {
  await app.listen({ host: config.host, port: config.port });
  console.log(`本地对话已启动：http://${config.host}:${config.port}`);
  console.log(`Ollama 地址：${config.ollamaUrl}`);
} catch (error) {
  console.error('启动失败：', error);
  process.exit(1);
}

async function shutdown(): Promise<void> {
  try {
    await app.close();
  } finally {
    process.exit(0);
  }
}

process.on('SIGINT', () => {
  void shutdown();
});
process.on('SIGTERM', () => {
  void shutdown();
});
