import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import {
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';

const MINUTE = 60_000;
const RESEND_MS = MINUTE;
const MAX_TRIES = 5;
const MAX_PER_HOUR = 5;

export interface CodeRules {
  /** How long a code works. */
  minutes: number;
  /** How long no new code is given once one runs out unused, or is guessed wrong too often. */
  lockMinutes: number;
}

/** Seconds left of each limit. Locked means: `expiresIn` is 0 and `unlocksIn` isn't. */
export interface CodeState {
  expiresIn: number;
  resendIn: number;
  unlocksIn: number;
}

interface Pending {
  hash: Buffer;
  expiresAt: number;
  unlocksAt: number;
  lockMs: number;
  tries: number;
}

/**
 * One-time codes for logging in and changing the password, one per `key`. Kept in memory,
 * hashed: a restart only means asking for a new code. Running several instances would need
 * a shared store.
 */
@Injectable()
export class PasswordCodeService {
  private readonly secret = randomBytes(32);
  private readonly pending = new Map<string, Pending>();
  private readonly sent = new Map<string, number[]>();

  state(key: string): CodeState {
    const now = Date.now();
    const left = (at = 0) => Math.max(0, Math.ceil((at - now) / 1000));
    const entry = this.pending.get(key);
    return {
      expiresIn: left(entry?.expiresAt),
      resendIn: left((this.sent.get(key)?.at(-1) ?? 0) + RESEND_MS),
      unlocksIn: left(entry?.unlocksAt),
    };
  }

  /** Makes a code that replaces any earlier one, and hands it to `deliver`. */
  async issue(
    key: string,
    rules: CodeRules,
    deliver: (code: string) => Promise<void>,
  ) {
    const now = Date.now();
    const state = this.state(key);
    if (!state.expiresIn && state.unlocksIn)
      throw this.refuse(
        key,
        'No new codes for now.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    if (state.resendIn)
      throw this.refuse(
        key,
        `A code was just sent. You can ask for another in ${state.resendIn} seconds.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    const sent = (this.sent.get(key) ?? []).filter(
      (at) => at > now - 60 * MINUTE,
    );
    if (sent.length >= MAX_PER_HOUR) {
      const wait = Math.ceil((sent[0] + 60 * MINUTE - now) / MINUTE);
      throw this.refuse(
        key,
        `Too many codes were requested. Try again in ${wait} ${wait === 1 ? 'minute' : 'minutes'}.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // Recorded before sending, so two quick requests can't both get through.
    this.sent.set(key, [...sent, now]);
    const code = randomInt(1_000_000).toString().padStart(6, '0');
    const expiresAt = now + rules.minutes * MINUTE;
    const lockMs = rules.lockMinutes * MINUTE;
    const entry = {
      hash: this.hash(key, code),
      expiresAt,
      unlocksAt: expiresAt + lockMs,
      lockMs,
      tries: 0,
    };
    this.pending.set(key, entry);
    try {
      await deliver(code);
    } catch (err) {
      if (this.pending.get(key) === entry) this.pending.delete(key);
      this.sent.set(key, sent);
      throw err;
    }
  }

  /** Uses the code up, or throws when it's wrong, expired or already used. */
  consume(key: string, code: string) {
    const entry = this.pending.get(key);
    if (!entry || entry.expiresAt <= Date.now())
      throw this.refuse(key, 'This code has expired. Ask for a new one.');
    if (timingSafeEqual(entry.hash, this.hash(key, code))) {
      this.pending.delete(key);
      this.sent.delete(key);
      return;
    }
    const left = MAX_TRIES - ++entry.tries;
    if (left > 0)
      throw this.refuse(
        key,
        `That code is wrong. ${left} ${left === 1 ? 'try' : 'tries'} left.`,
      );
    entry.expiresAt = Date.now();
    entry.unlocksAt = entry.expiresAt + entry.lockMs;
    throw this.refuse(key, 'Too many wrong tries. This code no longer works.');
  }

  /** The error carries the time limits, so the page can show its timers. */
  private refuse(
    key: string,
    message: string,
    status = HttpStatus.BAD_REQUEST,
  ) {
    const body = { statusCode: status, message, ...this.state(key) };
    return status === HttpStatus.BAD_REQUEST
      ? new BadRequestException(body)
      : new HttpException(body, status);
  }

  private hash(key: string, code: string) {
    return createHmac('sha256', this.secret).update(`${key}:${code}`).digest();
  }
}
