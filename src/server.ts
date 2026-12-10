import { createApp } from './app.js';

const PORT = Number(process.env.PORT ?? 3000);
const { app, sessionManager } = createApp();

const server = app.listen(PORT, () => {
  console.log(
    JSON.stringify({
      level: 'info',
      msg: 'Night Watch engine listening',
      port: PORT,
      env: process.env.NODE_ENV ?? 'development',
    })
  );
});

function shutdown(signal: string): void {
  console.log(JSON.stringify({ level: 'info', msg: 'Shutting down', signal }));
  sessionManager.clearAllTimers();
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
