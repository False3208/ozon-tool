import { spawn } from 'node:child_process';
const children = [
  spawn(process.execPath, ['--watch', 'apps/server/main.mjs'], { stdio: 'inherit' }),
  spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', '--config', 'apps/web/vite.config.ts'],
    { stdio: 'inherit' },
  ),
];
const close = () => children.forEach((child) => child.kill());
process.on('SIGINT', close);
process.on('SIGTERM', close);
children.forEach((child) => child.on('exit', close));
