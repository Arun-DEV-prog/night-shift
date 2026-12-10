import { SessionState } from '../types/session.types.js';

export function isAccountFrozen(session: SessionState, accountId: string): boolean {
  return session.frozenAccounts.has(accountId);
}

export function freezeAccount(session: SessionState, accountId: string): void {
  session.frozenAccounts.add(accountId);
}
