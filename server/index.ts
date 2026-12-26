import { buildApp } from './app';
import { loadConfig } from './config';
import { waitForPreviousInstance } from './restart';

try {
  await waitForPreviousInstance();
} catch (error) {
  console.error('重启等待失败：', error);
  process.exit(1);
}

const config = loadConfig();
const app = await buildApp({ config });

let listening = false;
const listenDeadline = Date.now() + 5000;
for (;;) {
  try {
    await app.listen({ host: config.host, port: config.port });
    listening = true;
    console.log(`本地对话已启动：http://${config.host}:${config.port}`);
    console.log(`Ollama 地址：${config.ollamaUrl}`);
    break;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EADDRINUSE' && Date.now() < listenDeadline) {
      await new Promise((resolve) => setTimeout(resolve, 120));
      continue;
    }
    console.error('启动失败：', error);
    process.exit(1);
  }
}
if (!listening) process.exit(1);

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
