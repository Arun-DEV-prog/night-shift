import { NightWatchEvent } from '../types/event.types.js';
import { ProcessedEventRecord, SessionState } from '../types/session.types.js';
import { parseDhakaTimestampMs } from '../utils/timestamp.js';

export function appendEventToHistory(session: SessionState, event: NightWatchEvent): void {
  const record: ProcessedEventRecord = {
    seq: event.seq,
    tsMs: parseDhakaTimestampMs(event.ts),
    event,
  };
  session.history.push(record);
  session.historyBySeq.set(event.seq, record);
}
