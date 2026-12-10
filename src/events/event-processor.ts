import { MONEY_TYPES, NightWatchEvent } from '../types/event.types.js';
import { HttpResult } from '../types/response.types.js';
import { SessionState } from '../types/session.types.js';
import { processAnalystVerdict } from '../banking/analyst-manager.js';
import { runDecisionPipeline } from '../banking/decision-pipeline.js';
import { RuleCompilationError, RuleCompiler } from '../rules/rule-compiler.js';
import { buildAckResponse, buildErrorResponse } from '../utils/response-builder.js';
import { appendEventToHistory } from './event-history.js';

export class EventProcessor {
  constructor(private readonly ruleCompiler: RuleCompiler) {}

  process(session: SessionState, event: NightWatchEvent): HttpResult {
    switch (event.type) {
      case 'SESSION_START': {
        // Handled at session creation; if ever reached here, return ACK
        return buildAckResponse();
      }

      case 'SESSION_END': {
        session.status = 'ENDED';
        appendEventToHistory(session, event);
        return buildAckResponse();
      }

      case 'RULES_UPDATE': {
        try {
          const compiled = this.ruleCompiler.compileRuleset(event.rules);
          session.currentRuleset = compiled;
          appendEventToHistory(session, event);
          return buildAckResponse();
        } catch (err) {
          if (err instanceof RuleCompilationError) {
            return buildErrorResponse(422, 'COMPILATION_FAILED');
          }
          throw err;
        }
      }

      case 'ANALYST_VERDICT': {
        processAnalystVerdict(session, event);
        appendEventToHistory(session, event);
        return buildAckResponse();
      }

      case 'LOGIN':
      case 'SIM_SWAP':
      case 'DEVICE_CHANGE':
      case 'PASSWORD_RESET':
      case 'BENEFICIARY_ADD': {
        appendEventToHistory(session, event);
        return buildAckResponse();
      }

      default: {
        if (MONEY_TYPES.has(event.type)) {
          const moneyEvent = event as NightWatchEvent & {
            account_id: string;
            amount: number;
          };
          const result = runDecisionPipeline(session, moneyEvent);
          appendEventToHistory(session, event);
          return result;
        }
        return buildErrorResponse(400, 'UNKNOWN_TYPE');
      }
    }
  }
}
