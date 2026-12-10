import { AnalystVerdictEvent } from '../types/event.types.js';
import { SessionState } from '../types/session.types.js';
import { captureHold, releaseHold } from './ledger.js';

export function processAnalystVerdict(
  session: SessionState,
  event: AnalystVerdictEvent
): void {
  const refRecord = session.historyBySeq.get(event.ref_seq);
  if (!refRecord) {
    return;
  }

  // A FRAUD verdict on a TRANSFER confirms its payee as a fraudster,
  // regardless of the original decision on that transfer.
  if (event.verdict === 'FRAUD' && refRecord.event.type === 'TRANSFER') {
    session.confirmedFraudPayees.add(refRecord.event.counterparty.account_id);
  }

  const hold = session.holds.get(event.ref_seq);
  if (!hold || hold.status !== 'OPEN') {
    return;
  }

  if (event.verdict === 'FRAUD') {
    releaseHold(session, hold);
  } else if (event.verdict === 'LEGIT') {
    captureHold(session, hold);
  }
}
