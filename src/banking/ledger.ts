import { HoldRecord, SessionState } from '../types/session.types.js';

export function getAvailableBalance(session: SessionState, accountId: string): number {
  const bal = session.availableBalances.get(accountId) ?? 0n;
  return Number(bal);
}

export function hasSufficientFunds(
  session: SessionState,
  accountId: string,
  amount: number
): boolean {
  const bal = session.availableBalances.get(accountId) ?? 0n;
  return bal >= BigInt(amount);
}

export function creditAccount(session: SessionState, accountId: string, amount: number): void {
  const current = session.availableBalances.get(accountId) ?? 0n;
  session.availableBalances.set(accountId, current + BigInt(amount));
}

export function debitAccount(session: SessionState, accountId: string, amount: number): void {
  const current = session.availableBalances.get(accountId) ?? 0n;
  session.availableBalances.set(accountId, current - BigInt(amount));
}

export function reserveHoldAmount(
  session: SessionState,
  accountId: string,
  amount: number
): void {
  const current = session.availableBalances.get(accountId) ?? 0n;
  session.availableBalances.set(accountId, current - BigInt(amount));
}

export function releaseHold(session: SessionState, hold: HoldRecord): void {
  if (hold.status !== 'OPEN') return;
  hold.status = 'RELEASED';
  const current = session.availableBalances.get(hold.accountId) ?? 0n;
  session.availableBalances.set(hold.accountId, current + hold.amount);
}

export function captureHold(session: SessionState, hold: HoldRecord): void {
  if (hold.status !== 'OPEN') return;
  hold.status = 'CAPTURED';
  if (hold.rail === 'INTERNAL' && hold.counterpartyAccountId) {
    const destCurrent = session.availableBalances.get(hold.counterpartyAccountId) ?? 0n;
    session.availableBalances.set(hold.counterpartyAccountId, destCurrent + hold.amount);
  }
}
