import { HttpException, HttpStatus, Injectable } from "@nestjs/common";

type Counter = { count: number; windowStart: number; lockedUntil: number };

/** Failed attempts allowed for one account before it is locked for LOCK_MS. */
const ACCOUNT_FAILURES = 5;
/** Failed attempts allowed from one network address (any accounts) before it is locked. */
const ADDRESS_FAILURES = 30;
const WINDOW_MS = 15 * 60 * 1000;
const LOCK_MS = 15 * 60 * 1000;

/**
 * Slows down password guessing: counts failed sign-ins per account and per network address,
 * and answers 429 while either is locked. Kept in memory, so a restart clears it.
 */
@Injectable()
export class LoginThrottleService {
  private readonly counters = new Map<string, Counter>();

  /** Throws 429 if this account or address is locked. Call before checking the password. */
  assertAllowed(scope: string, account: string, address: string | undefined) {
    const now = Date.now();
    for (const key of this.keys(scope, account, address)) {
      if (!key) continue;
      const counter = this.counters.get(key);
      if (counter && counter.lockedUntil > now) {
        const minutes = Math.max(1, Math.ceil((counter.lockedUntil - now) / 60_000));
        throw new HttpException(
          `Too many failed sign-in attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }
  }

  recordFailure(scope: string, account: string, address: string | undefined) {
    const now = Date.now();
    const [accountKey, addressKey] = this.keys(scope, account, address);
    this.bump(accountKey, ACCOUNT_FAILURES, now);
    if (addressKey) this.bump(addressKey, ADDRESS_FAILURES, now);
    this.prune(now);
  }

  /** A successful sign-in clears the account's count (not the address's). */
  recordSuccess(scope: string, account: string) {
    this.counters.delete(this.keys(scope, account, undefined)[0]);
  }

  /** Runs a sign-in check, counting a thrown 401 as a failure. */
  guard<T>(scope: string, account: string, address: string | undefined, attempt: () => T): T {
    this.assertAllowed(scope, account, address);
    try {
      const result = attempt();
      this.recordSuccess(scope, account);
      return result;
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() === HttpStatus.UNAUTHORIZED) {
        this.recordFailure(scope, account, address);
      }
      throw error;
    }
  }

  /** Async form of guard(). */
  async guardAsync<T>(scope: string, account: string, address: string | undefined, attempt: () => Promise<T>): Promise<T> {
    this.assertAllowed(scope, account, address);
    try {
      const result = await attempt();
      this.recordSuccess(scope, account);
      return result;
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() === HttpStatus.UNAUTHORIZED) {
        this.recordFailure(scope, account, address);
      }
      throw error;
    }
  }

  private keys(scope: string, account: string, address: string | undefined): [string, string | undefined] {
    return [`${scope}:account:${account.trim().toLowerCase().slice(0, 254)}`, address ? `${scope}:address:${address}` : undefined];
  }

  private bump(key: string, limit: number, now: number) {
    const counter = this.counters.get(key);
    if (!counter || now - counter.windowStart > WINDOW_MS) {
      this.counters.set(key, { count: 1, windowStart: now, lockedUntil: 0 });
      return;
    }
    counter.count += 1;
    if (counter.count >= limit) {
      counter.lockedUntil = now + LOCK_MS;
      counter.count = 0;
      counter.windowStart = now;
    }
  }

  private prune(now: number) {
    if (this.counters.size < 10_000) return;
    for (const [key, counter] of this.counters) {
      if (counter.lockedUntil <= now && now - counter.windowStart > WINDOW_MS) this.counters.delete(key);
    }
  }
}
