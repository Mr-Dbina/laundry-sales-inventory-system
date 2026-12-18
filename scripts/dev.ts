// Runs the API (tsx watch) and Vite together; Ctrl+C stops both.
import { spawn } from 'node:child_process';

const procs = [
  spawn('npx tsx watch --env-file-if-exists=.env src/server/index.ts', {
    stdio: 'inherit',
    shell: true,
  }),
  spawn('npx vite', { stdio: 'inherit', shell: true }),
];
const stop = () => procs.forEach((p) => p.kill());
process.on('SIGINT', stop);
procs.forEach((p) =>
  p.on('exit', (code) => {
    stop();
    process.exit(code ?? 0);
  }),
);
