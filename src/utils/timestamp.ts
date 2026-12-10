const TIMESTAMP_REGEX = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\+06:00$/;
const DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidDhakaTimestamp(ts: string): boolean {
  const match = TIMESTAMP_REGEX.exec(ts);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);

  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;
  if (hour < 0 || hour > 23) return false;
  if (minute < 0 || minute > 59) return false;
  if (second < 0 || second > 59) return false;

  const d = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

export function isValidDateString(dateStr: string): boolean {
  const match = DATE_REGEX.exec(dateStr);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

export function parseDhakaTimestampMs(ts: string): number {
  return Date.parse(ts);
}

/**
 * Returns the hour (0-23) on a clock in Dhaka for a YYYY-MM-DDTHH:MM:SS+06:00 timestamp.
 */
export function getDhakaHour(ts: string): number {
  const match = TIMESTAMP_REGEX.exec(ts);
  if (match) {
    return Number(match[4]);
  }
  const ms = Date.parse(ts);
  const dhakaDate = new Date(ms + 6 * 3600 * 1000);
  return dhakaDate.getUTCHours();
}

/**
 * Returns "YYYY-MM-DDTHH" in Dhaka time for hold capacity bucketing.
 */
export function getDhakaHourKey(ts: string): string {
  const match = TIMESTAMP_REGEX.exec(ts);
  if (match) {
    return `${match[1]}-${match[2]}-${match[3]}T${match[4]}`;
  }
  const ms = Date.parse(ts);
  const d = new Date(ms + 6 * 3600 * 1000);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}`;
}

/**
 * Returns the Dhaka calendar date "YYYY-MM-DD" of a timestamp.
 */
export function getDhakaDateString(ts: string): string {
  const match = TIMESTAMP_REGEX.exec(ts);
  if (match) {
    return `${match[1]}-${match[2]}-${match[3]}`;
  }
  const ms = Date.parse(ts);
  const d = new Date(ms + 6 * 3600 * 1000);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Counts calendar days in Dhaka between firstSeenDate (YYYY-MM-DD) and event ts.
 */
export function getDhakaCalendarDaysDiff(firstSeenDate: string, eventTs: string): number | null {
  const m1 = DATE_REGEX.exec(firstSeenDate);
  if (!m1) return null;
  const eventDateStr = getDhakaDateString(eventTs);
  const m2 = DATE_REGEX.exec(eventDateStr);
  if (!m2) return null;

  const d1 = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]));
  const d2 = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]));
  return Math.round((d2 - d1) / 86_400_000);
}

/**
 * Whole minutes, rounded down, from earlierMs to laterMs.
 */
export function wholeMinutesBetween(earlierMs: number, laterMs: number): number {
  return Math.floor((laterMs - earlierMs) / 60_000);
}
