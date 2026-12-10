import { Request, Response } from 'express';
import { EventOrderingEngine } from '../core/event-ordering.js';
import { checkIdempotency, recordSeqResult } from '../core/idempotency.js';
import { SessionLockManager } from '../core/session-lock.js';
import { SessionManager } from '../core/session-manager.js';
import { RuleCompilationError, RuleCompiler } from '../rules/rule-compiler.js';
import { validateEventPayload } from '../schemas/event.schema.js';
import { MONEY_TYPES, SessionStartEvent } from '../types/event.types.js';
import { HttpResult } from '../types/response.types.js';
import { CompiledRuleset } from '../types/rules.types.js';
import { buildAckResponse, buildErrorResponse } from '../utils/response-builder.js';

export class DecideController {
  constructor(
    private readonly sessionManager: SessionManager,
    private readonly lockManager: SessionLockManager,
    private readonly ruleCompiler: RuleCompiler,
    private readonly orderingEngine: EventOrderingEngine
  ) {}

  handleDecide = async (req: Request, res: Response): Promise<void> => {
    const validation = validateEventPayload(req.body);
    if (!validation.ok) {
      res.status(validation.status).json({ error: validation.error });
      return;
    }

    const event = validation.event;

    if (event.type === 'SESSION_START') {
      const result = await this.handleSessionStart(event, req.body);
      res.status(result.status).json(result.body);
      return;
    }

    const session = this.sessionManager.getSession(event.session_id);
    if (!session) {
      res.status(400).json({ error: 'UNKNOWN_SESSION' });
      return;
    }

    if (MONEY_TYPES.has(event.type)) {
      const moneyEvent = event as typeof event & { account_id: string };
      if (!session.openingBalances.has(moneyEvent.account_id)) {
        res.status(400).json({ error: 'UNKNOWN_ACCOUNT' });
        return;
      }
      if (event.type === 'TRANSFER' && event.rail === 'INTERNAL') {
        if (!session.openingBalances.has(event.counterparty.account_id)) {
          res.status(400).json({ error: 'UNKNOWN_ACCOUNT' });
          return;
        }
      }
    }

    const result = await this.orderingEngine.submit(session, event, req.body);
    res.status(result.status).json(result.body);
  };

  private async handleSessionStart(
    event: SessionStartEvent,
    rawPayload: unknown
  ): Promise<HttpResult> {
    return this.lockManager.runExclusive(event.session_id, () => {
      const existing = this.sessionManager.getSession(event.session_id);
      if (existing) {
        const idem = checkIdempotency(existing, event.seq, rawPayload);
        if (idem.kind === 'RESOLVED') {
          return idem.result;
        }
        return buildErrorResponse(409, 'PAYLOAD_MISMATCH');
      }

      let compiledRuleset: CompiledRuleset;
      let result: HttpResult;

      try {
        compiledRuleset = this.ruleCompiler.compileRuleset(event.config.rules);
        result = buildAckResponse();
      } catch (err) {
        if (err instanceof RuleCompilationError) {
          compiledRuleset = {
            version: event.config.rules.version,
            default: {
              decision: event.config.rules.default.decision,
              reason: event.config.rules.default.reason,
            },
            rules: [],
            requiredFacts: new Set<string>(),
          };
          result = buildErrorResponse(422, 'COMPILATION_FAILED');
        } else {
          throw err;
        }
      }

      const session = this.sessionManager.createSession(event, compiledRuleset);
      recordSeqResult(session, event.seq, rawPayload, result);
      session.expectedNextSeq = event.seq + 1;
      return result;
    });
  }
}
