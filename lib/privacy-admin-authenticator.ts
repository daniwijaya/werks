import { and, eq, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "../db/schema.ts";
import { privacyAdminAuthEvents, privacyAdminAuthenticators, privacyAdminRecoveryCodes } from "../db/schema.ts";

export const TOTP_FAILURE_WINDOW_MS = 15 * 60_000;
export const TOTP_LOCKOUT_MS = 15 * 60_000;
export const TOTP_MAX_FAILURES = 5;

type Database = PostgresJsDatabase<typeof schema>;

export type AuthenticatorState = {
  failedAttempts: number;
  failureWindowStartedAt: Date | null;
  lockedUntil: Date | null;
  lastAcceptedStep: number | null;
  lastUsedAt: Date | null;
};

export type AuthenticatorAuditTransaction = {
  lockActiveAuthenticator(userId: string): Promise<AuthenticatorState | null>;
  saveAuthenticatorState(userId: string, state: AuthenticatorState, now: Date): Promise<void>;
  appendEvent(event: {
    actorUserId: string;
    eventType: "authenticator_verification_succeeded" | "authenticator_verification_failed" | "authenticator_lockout_started";
    reasonCode?: string;
  }): Promise<void>;
};

/** Small transaction interface makes ordering and audit-failure behavior testable without a database. */
export type AuthenticatorAuditStore = {
  transaction<T>(callback: (tx: AuthenticatorAuditTransaction) => Promise<T>): Promise<T>;
};

export function isAuthenticatorLocked(lockedUntil: Date | null, now: Date) {
  return lockedUntil !== null && lockedUntil.getTime() > now.getTime();
}

/** Drizzle adapter. SELECT FOR UPDATE serializes failures so one lockout transition emits one event. */
export function createAuthenticatorAuditStore(db: Database): AuthenticatorAuditStore {
  return {
    transaction: (callback) => db.transaction(async (tx) => callback({
      lockActiveAuthenticator: async (userId) => {
        const [record] = await tx.select({
          failedAttempts: privacyAdminAuthenticators.failedAttempts,
          failureWindowStartedAt: privacyAdminAuthenticators.failureWindowStartedAt,
          lockedUntil: privacyAdminAuthenticators.lockedUntil,
          lastAcceptedStep: privacyAdminAuthenticators.lastAcceptedStep,
          lastUsedAt: privacyAdminAuthenticators.lastUsedAt,
        }).from(privacyAdminAuthenticators).where(and(
          eq(privacyAdminAuthenticators.userId, userId),
          eq(privacyAdminAuthenticators.status, "active"),
        )).for("update").limit(1);
        return record ?? null;
      },
      saveAuthenticatorState: async (userId, state, now) => {
        const [updated] = await tx.update(privacyAdminAuthenticators).set({
          failedAttempts: state.failedAttempts,
          failureWindowStartedAt: state.failureWindowStartedAt,
          lockedUntil: state.lockedUntil,
          lastAcceptedStep: state.lastAcceptedStep,
          lastUsedAt: state.lastUsedAt,
          updatedAt: now,
        }).where(and(
          eq(privacyAdminAuthenticators.userId, userId),
          eq(privacyAdminAuthenticators.status, "active"),
        )).returning({ userId: privacyAdminAuthenticators.userId });
        if (!updated) throw new Error("Active authenticator changed during verification.");
      },
      appendEvent: async (event) => {
        await tx.insert(privacyAdminAuthEvents).values(event);
      },
    })),
  };
}

/** Failure state and its audit events commit or roll back together. */
async function recordFailedAttempt(store: AuthenticatorAuditStore, userId: string, now: Date, reasonCode: string, isTotp: boolean) {
  return store.transaction(async (tx) => {
    const current = await tx.lockActiveAuthenticator(userId);
    if (!current || isAuthenticatorLocked(current.lockedUntil, now)) return false;

    const windowExpired = current.failureWindowStartedAt === null
      || current.failureWindowStartedAt.getTime() < now.getTime() - TOTP_FAILURE_WINDOW_MS;
    const failedAttempts = windowExpired ? 1 : current.failedAttempts + 1;
    const lockoutStarted = failedAttempts >= TOTP_MAX_FAILURES;
    const nextState: AuthenticatorState = {
      ...current,
      failedAttempts,
      failureWindowStartedAt: windowExpired ? now : current.failureWindowStartedAt,
      lockedUntil: lockoutStarted ? new Date(now.getTime() + TOTP_LOCKOUT_MS) : null,
    };

    await tx.saveAuthenticatorState(userId, nextState, now);
    if (isTotp) await tx.appendEvent({ actorUserId: userId, eventType: "authenticator_verification_failed", reasonCode });
    if (lockoutStarted) {
      await tx.appendEvent({ actorUserId: userId, eventType: "authenticator_lockout_started", reasonCode: "failed_attempt_threshold" });
    }
    return true;
  });
}

export function recordTotpFailureWithAudit(store: AuthenticatorAuditStore, userId: string, now: Date, reasonCode = "totp_invalid") {
  return recordFailedAttempt(store, userId, now, reasonCode, true);
}

/** Recovery-code failures share the limiter but are not mislabeled as OTP verification events. */
export function recordRecoveryFailureWithAudit(store: AuthenticatorAuditStore, userId: string, now: Date) {
  return recordFailedAttempt(store, userId, now, "recovery_invalid", false);
}

/** Consumes a fresh step and records success atomically; replay/race failures are audited without increasing the failure counter. */
export async function consumeTotpStepWithAudit(store: AuthenticatorAuditStore, userId: string, step: number, now: Date) {
  return store.transaction(async (tx) => {
    const current = await tx.lockActiveAuthenticator(userId);
    if (!current || isAuthenticatorLocked(current.lockedUntil, now)) return false;
    if (current.lastAcceptedStep !== null && current.lastAcceptedStep >= step) {
      await tx.appendEvent({ actorUserId: userId, eventType: "authenticator_verification_failed", reasonCode: "totp_replay" });
      return false;
    }

    const nextState: AuthenticatorState = {
      ...current,
      failedAttempts: 0,
      failureWindowStartedAt: null,
      lockedUntil: null,
      lastAcceptedStep: step,
      lastUsedAt: now,
    };
    await tx.saveAuthenticatorState(userId, nextState, now);
    await tx.appendEvent({ actorUserId: userId, eventType: "authenticator_verification_succeeded", reasonCode: "totp" });
    return true;
  });
}

/** Existing call sites use Drizzle; tests can exercise the same transaction logic through an isolated store mock. */
export async function recordTotpFailure(db: Database, userId: string, now: Date, reasonCode = "totp_invalid") {
  return recordTotpFailureWithAudit(createAuthenticatorAuditStore(db), userId, now, reasonCode);
}

export async function recordRecoveryFailure(db: Database, userId: string, now: Date) {
  return recordRecoveryFailureWithAudit(createAuthenticatorAuditStore(db), userId, now);
}

/** Consumes one hashed recovery code and revokes only that user's active authenticator atomically. */
export async function recoverAuthenticatorWithCodeHash(db: Database, userId: string, codeHash: string, now: Date) {
  const result = await db.transaction(async (tx) => {
    const [authenticator] = await tx.select({ lockedUntil: privacyAdminAuthenticators.lockedUntil }).from(privacyAdminAuthenticators).where(and(
      eq(privacyAdminAuthenticators.userId, userId),
      eq(privacyAdminAuthenticators.status, "active"),
    )).for("update").limit(1);
    if (!authenticator || isAuthenticatorLocked(authenticator.lockedUntil, now)) return "unavailable" as const;

    const [code] = await tx.select({ id: privacyAdminRecoveryCodes.id }).from(privacyAdminRecoveryCodes).where(and(
      eq(privacyAdminRecoveryCodes.userId, userId),
      eq(privacyAdminRecoveryCodes.codeHash, codeHash),
      isNull(privacyAdminRecoveryCodes.usedAt),
    )).for("update").limit(1);
    if (!code) return "invalid" as const;

    const [consumed] = await tx.update(privacyAdminRecoveryCodes).set({ usedAt: now }).where(and(
      eq(privacyAdminRecoveryCodes.id, code.id),
      isNull(privacyAdminRecoveryCodes.usedAt),
    )).returning({ id: privacyAdminRecoveryCodes.id });
    if (!consumed) return "invalid" as const;

    const [revoked] = await tx.update(privacyAdminAuthenticators).set({
      status: "revoked",
      revokedAt: now,
      updatedAt: now,
    }).where(and(
      eq(privacyAdminAuthenticators.userId, userId),
      eq(privacyAdminAuthenticators.status, "active"),
    )).returning({ userId: privacyAdminAuthenticators.userId });
    if (!revoked) throw new Error("Active authenticator changed during recovery.");
    await tx.insert(privacyAdminAuthEvents).values({ actorUserId: userId, eventType: "authenticator_recovery_used" });
    return "recovered" as const;
  });

  if (result === "invalid") await recordRecoveryFailure(db, userId, now);
  return result;
}

export async function consumeTotpStep(db: Database, userId: string, step: number, now: Date) {
  return consumeTotpStepWithAudit(createAuthenticatorAuditStore(db), userId, step, now);
}
