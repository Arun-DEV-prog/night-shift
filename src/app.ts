import path from 'node:path';
import express, { Express } from 'express';
import { DecideController } from './controllers/decide.controller.js';
import { EventOrderingEngine } from './core/event-ordering.js';
import { SessionLockManager } from './core/session-lock.js';
import { SessionManager } from './core/session-manager.js';
import { EventProcessor } from './events/event-processor.js';
import { globalErrorMiddleware, jsonSyntaxErrorMiddleware } from './middleware/error.middleware.js';
import { createDecideRouter } from './routes/decide.route.js';
import { createHealthRouter } from './routes/health.route.js';
import { RuleCompiler } from './rules/rule-compiler.js';
import { RuleRegistry } from './rules/rule-registry.js';

export interface AppContext {
  app: Express;
  sessionManager: SessionManager;
}

export function createApp(): AppContext {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb', strict: false }));
  app.use(jsonSyntaxErrorMiddleware);

  const sessionManager = new SessionManager();
  const lockManager = new SessionLockManager();
  const ruleRegistry = new RuleRegistry();
  const ruleCompiler = new RuleCompiler(ruleRegistry);
  const eventProcessor = new EventProcessor(ruleCompiler);
  const orderingEngine = new EventOrderingEngine(lockManager, (session, event) =>
    eventProcessor.process(session, event)
  );
  const decideController = new DecideController(
    sessionManager,
    lockManager,
    ruleCompiler,
    orderingEngine
  );

  app.use(express.static(path.resolve(process.cwd(), 'public')));
  app.use(createHealthRouter());
  app.use(createDecideRouter(decideController));
  app.use(globalErrorMiddleware);

  return { app, sessionManager };
}
