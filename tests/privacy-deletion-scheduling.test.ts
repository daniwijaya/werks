import assert from "node:assert/strict";
import test from "node:test";
import {
  assertSchedulingConfirmation,
  DeletionSchedulingError,
  DELETION_SCHEDULING_DIAGNOSTICS,
  scheduleDeletionOperation,
  type ScheduleOperationInput,
  type ScheduleOperationStore,
} from "../lib/privacy-deletion-scheduling.ts";

const syntheticInput: ScheduleOperationInput = {
  requestId: "request-fixture",
  targetUserId: "user-fixture",
  adminUserId: "admin-fixture",
  manifestDigest: "a".repeat(64),
  waitMs: 24 * 60 * 60 * 1000,
};
const databaseClock = new Date("2026-01-02T03:04:05.000Z");

function syntheticStore(failure?: "lock" | "manifest-query" | "operation" | "audit" | "commit", currentDigest = syntheticInput.manifestDigest) {
  const committed = { operations: [] as unknown[], audits: [] as unknown[] };
  const store: ScheduleOperationStore = {
    async transaction(work) {
      const staged = { operations: [...committed.operations], audits: [...committed.audits] };
      const result = await work({
        async lockTarget() {
          if (failure === "lock") throw new Error("synthetic transaction failure");
        },
        async getManifestDigest() {
          if (failure === "manifest-query") throw new Error("synthetic manifest query failure");
          return currentDigest;
        },
        async getDatabaseTime() {
          return databaseClock;
        },
        async createOperation(input) {
          if (failure === "operation") throw new Error("synthetic insert failure");
          staged.operations.push(input);
          return "operation-fixture";
        },
        async insertWaitingAudit(input) {
          if (failure === "audit") throw new Error("synthetic audit failure");
          staged.audits.push(input);
        },
      });
      if (failure === "commit") throw new Error("synthetic commit failure");
      committed.operations = staged.operations;
      committed.audits = staged.audits;
      return result;
    },
  };
  return { store, committed };
}

async function expectDiagnostic(promise: Promise<unknown>, expected: string) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof DeletionSchedulingError);
    assert.equal(error.diagnosticCode, expected);
    return true;
  });
}

test("confirmation mismatch gets a sanitized diagnostic before any transaction", () => {
  assert.throws(
    () => assertSchedulingConfirmation("DELETE fixture", "DELETE fixture DELETE fixture"),
    (error: unknown) => error instanceof DeletionSchedulingError
      && error.diagnosticCode === DELETION_SCHEDULING_DIAGNOSTICS.confirmationMismatch,
  );
});

test("changed or malformed manifest is rejected before creating an operation", async () => {
  const { store, committed } = syntheticStore(undefined, "b".repeat(64));
  await expectDiagnostic(scheduleDeletionOperation(store, syntheticInput), DELETION_SCHEDULING_DIAGNOSTICS.manifestChanged);
  assert.deepEqual(committed, { operations: [], audits: [] });

  await expectDiagnostic(
    scheduleDeletionOperation(store, { ...syntheticInput, manifestDigest: "not-a-digest" }),
    DELETION_SCHEDULING_DIAGNOSTICS.manifestChanged,
  );
});

test("database transaction failures are classified without exposing provider details", async () => {
  for (const failure of ["lock", "manifest-query", "commit"] as const) {
    const { store, committed } = syntheticStore(failure);
    await expectDiagnostic(scheduleDeletionOperation(store, syntheticInput), DELETION_SCHEDULING_DIAGNOSTICS.transactionFailure);
    assert.deepEqual(committed, { operations: [], audits: [] });
  }
});

test("operation insertion failures roll back without adding audit history", async () => {
  const { store, committed } = syntheticStore("operation");
  await expectDiagnostic(scheduleDeletionOperation(store, syntheticInput), DELETION_SCHEDULING_DIAGNOSTICS.operationCreationFailure);
  assert.deepEqual(committed, { operations: [], audits: [] });
});

test("audit insertion failures roll back the staged operation", async () => {
  const { store, committed } = syntheticStore("audit");
  await expectDiagnostic(scheduleDeletionOperation(store, syntheticInput), DELETION_SCHEDULING_DIAGNOSTICS.auditInsertionFailure);
  assert.deepEqual(committed, { operations: [], audits: [] });
});

test("successful schedule atomically binds the synthetic manifest and exact 24-hour database-clock interval", async () => {
  const { store, committed } = syntheticStore();
  const result = await scheduleDeletionOperation(store, syntheticInput);
  assert.equal(result.operationId, "operation-fixture");
  assert.equal(result.createdAt.toISOString(), databaseClock.toISOString());
  assert.equal(result.waitUntil.toISOString(), "2026-01-03T03:04:05.000Z");
  assert.equal(committed.operations.length, 1);
  assert.equal(committed.audits.length, 1);
});
