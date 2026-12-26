import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const RESTART_AFTER_ENV = 'OLLAMA_CHAT_RESTART_AFTER_PID';

function processExists(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** A successor waits for this process to disappear before opening the database and port. */
export async function waitForPreviousInstance(timeoutMs = 10_000): Promise<void> {
  const rawPid = process.env[RESTART_AFTER_ENV];
  if (!rawPid) return;
  delete process.env[RESTART_AFTER_ENV];
  const pid = Number(rawPid);
  if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) return;
  const deadline = Date.now() + timeoutMs;
  while (processExists(pid)) {
    if (Date.now() >= deadline) {
      throw new Error(`等待旧服务进程 ${pid} 退出超时。`);
    }
    await delay(50);
  }
}

function spawnSuccessor(): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [...process.execArgv, ...process.argv.slice(1)],
      {
        cwd: process.cwd(),
        env: { ...process.env, [RESTART_AFTER_ENV]: String(process.pid) },
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      },
    );
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

/**
 * Default restart action used by the HTTP endpoint: start a detached successor
 * that waits for this PID, then leave this process so the new one can bind.
 */
export async function restartChatService(): Promise<void> {
  await spawnSuccessor();
  setTimeout(() => process.exit(0), 80);
}
