import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

type Level = 'debug' | 'info' | 'warn' | 'error';
export type LogFields = {
  requestId?: string;
  userId?: number;
  durationMs?: number;
  [key: string]: unknown;
};
export type Logger = (level: Level, action: string, fields?: LogFields) => void;

// Never pass passwords, cookies, or tokens in fields (TRD 2.6).
export function createLogger(dir: string | null): Logger {
  if (dir) mkdirSync(dir, { recursive: true });
  return (level, action, fields = {}) => {
    const time = new Date().toISOString();
    const line = JSON.stringify({ time, level, action, ...fields });
    (level === 'error' ? process.stderr : process.stdout).write(line + '\n');
    if (dir) appendFileSync(join(dir, `app-${time.slice(0, 10)}.log`), line + '\n');
  };
}
