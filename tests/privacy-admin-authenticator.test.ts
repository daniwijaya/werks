import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  consumeTotpStepWithAudit,
  recordTotpFailureWithAudit,
  TOTP_LOCKOUT_MS,
  type AuthenticatorAuditStore,
  type AuthenticatorAuditTransaction,
  type AuthenticatorState,
} from "../lib/privacy-admin-authenticator.ts";
import { totpForStep, verifyTotp } from "../lib/privacy-totp.ts";

const actor = "synthetic-admin-fixture";
const fixedNow = new Date("2026-11-27T04:00:00.000Z");

function createStore(options: { failEventType?: string } = {}) {
  let state: AuthenticatorState = {
    failedAttempts: 0,
    failureWindowStartedAt: null,
    lockedUntil: null,
    lastAcceptedStep: null,
    lastUsedAt: null,
  };
  let events: Array<{ actorUserId: string; eventType: string; reasonCode?: string }> = [];
  let queue = Promise.resolve();

  const store: AuthenticatorAuditStore = {
    async transaction<T>(callback: (tx: AuthenticatorAuditTransaction) => Promise<T>) {
      const previous = queue;
      let release!: () => void;
      queue = new Promise<void>((resolve) => { release = resolve; });
      await previous;
      const nextState = { ...state };
      const nextEvents = [...events];
      const tx: AuthenticatorAuditTransaction = {
        async lockActiveAuthenticator(userId) {
          return userId === actor ? { ...nextState } : null;
        },
        async saveAuthenticatorState(userId, updated) {
          if (userId !== actor) throw new Error("fixture missing");
          Object.assign(nextState, updated);
        },
        async appendEvent(event) {
          if (event.eventType === options.failEventType) throw new Error("synthetic audit write failure");
          nextEvents.push(event);
        },
      };
      try {
        const result = await callback(tx);
        state = nextState;
        events = nextEvents;
        return result;
      } finally {
        release();
      }
    },
  };
  return { store, getState: () => ({ ...state }), getEvents: () => [...events] };
}

test("successful OTP consumption and success audit are atomic", async () => {
  const fixture = createStore();
  const accepted = await consumeTotpStepWithAudit(fixture.store, actor, 42, fixedNow);
  assert.equal(accepted, true);
  assert.equal(fixture.getState().lastAcceptedStep, 42);
  assert.deepEqual(fixture.getEvents().map((event) => event.eventType), ["authenticator_verification_succeeded"]);
});

test("valid and invalid OTP inputs route to success and failure audit events", async () => {
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  const step = 1_900_000;
  const now = new Date(step * 30_000);
  const fixture = createStore();
  const validCode = totpForStep(secret, step);
  const matched = verifyTotp(secret, validCode, now.getTime(), null, 0);
  assert.equal(matched, step);
  assert.equal(await consumeTotpStepWithAudit(fixture.store, actor, matched!, now), true);
  assert.equal(verifyTotp(secret, "000000", now.getTime(), step, 0), null);
  await recordTotpFailureWithAudit(fixture.store, actor, now, "totp_invalid");
  assert.deepEqual(fixture.getEvents().map((event) => event.eventType), [
    "authenticator_verification_succeeded",
    "authenticator_verification_failed",
  ]);
});

test("invalid OTP increments failure state and records a minimized failure event", async () => {
  const fixture = createStore();
  await recordTotpFailureWithAudit(fixture.store, actor, fixedNow, "totp_invalid");
  assert.equal(fixture.getState().failedAttempts, 1);
  assert.deepEqual(fixture.getEvents().map((event) => [event.eventType, event.reasonCode]), [["authenticator_verification_failed", "totp_invalid"]]);
});

test("replayed OTP is rejected and audited without consuming it again", async () => {
  const fixture = createStore();
  await consumeTotpStepWithAudit(fixture.store, actor, 42, fixedNow);
  const replayAccepted = await consumeTotpStepWithAudit(fixture.store, actor, 42, new Date(fixedNow.getTime() + 1_000));
  assert.equal(replayAccepted, false);
  assert.equal(fixture.getState().lastAcceptedStep, 42);
  assert.deepEqual(fixture.getEvents().map((event) => event.reasonCode), ["totp", "totp_replay"]);
});

test("concurrent invalid attempts start one lockout event for the lockout period", async () => {
  const fixture = createStore();
  await Promise.all(Array.from({ length: 12 }, () => recordTotpFailureWithAudit(fixture.store, actor, fixedNow)));
  const events = fixture.getEvents();
  assert.equal(fixture.getState().failedAttempts, 5);
  assert.equal(fixture.getState().lockedUntil?.getTime(), fixedNow.getTime() + TOTP_LOCKOUT_MS);
  assert.equal(events.filter((event) => event.eventType === "authenticator_verification_failed").length, 5);
  assert.equal(events.filter((event) => event.eventType === "authenticator_lockout_started").length, 1);
  assert.equal(await consumeTotpStepWithAudit(fixture.store, actor, 100, fixedNow), false);
});

test("audit write failure rolls back OTP state and prevents successful authorization", async () => {
  const successFixture = createStore({ failEventType: "authenticator_verification_succeeded" });
  await assert.rejects(consumeTotpStepWithAudit(successFixture.store, actor, 77, fixedNow), /synthetic audit write failure/u);
  assert.equal(successFixture.getState().lastAcceptedStep, null);
  assert.equal(successFixture.getEvents().length, 0);

  const failureFixture = createStore({ failEventType: "authenticator_lockout_started" });
  for (let attempt = 0; attempt < 4; attempt += 1) await recordTotpFailureWithAudit(failureFixture.store, actor, fixedNow);
  await assert.rejects(recordTotpFailureWithAudit(failureFixture.store, actor, fixedNow), /synthetic audit write failure/u);
  assert.equal(failureFixture.getState().failedAttempts, 4);
  assert.equal(failureFixture.getState().lockedUntil, null);
  assert.equal(failureFixture.getEvents().filter((event) => event.eventType === "authenticator_verification_failed").length, 4);
});

test("migration 0021 preserves prior event types and only expands the existing constraint", () => {
  const migration = readFileSync(new URL("../drizzle/0021_authenticator_audit_events.sql", import.meta.url), "utf8");
  const schema = readFileSync(new URL("../db/schema.ts", import.meta.url), "utf8");
  const journal = JSON.parse(readFileSync(new URL("../drizzle/meta/_journal.json", import.meta.url), "utf8")) as {
    entries: Array<{ idx: number; tag: string }>;
  };
  for (const eventType of [
    "authenticator_enrollment_completed",
    "authenticator_recovery_used",
    "deletion_waiting_period_started",
    "deletion_grant_consumed",
    "deletion_stage_blocked",
    "deletion_completed",
    "authenticator_verification_succeeded",
    "authenticator_verification_failed",
    "authenticator_lockout_started",
  ]) {
    assert.ok(migration.includes(`'${eventType}'`), `migration preserves/adds ${eventType}`);
    assert.ok(schema.includes(`'${eventType}'`), `Drizzle schema accepts ${eventType}`);
  }
  assert.equal((migration.match(/ALTER TABLE/gu) ?? []).length, 2);
  assert.doesNotMatch(migration, /\b(DROP TABLE|DELETE FROM|TRUNCATE|DROP COLUMN)\b/iu);
  assert.equal(journal.entries.find((entry) => entry.tag === "0021_authenticator_audit_events")?.idx, 21);
  assert.equal(journal.entries.at(-1)?.idx, 22);
  assert.equal(journal.entries.at(-1)?.tag, "0022_heavy_obadiah_stane");
});
