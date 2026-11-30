import assert from "node:assert/strict";
import test from "node:test";
import { assertDeletionOperationClaim, type DeletionOperationSnapshot } from "../lib/privacy-deletion-operation-claim.ts";

const waiting: DeletionOperationSnapshot = {
  id: "operation-fixture",
  requestId: "request-fixture",
  targetUserId: "target-fixture",
  adminUserId: "admin-fixture",
  status: "waiting",
  manifestDigest: "a".repeat(64),
  waitUntil: new Date("2026-11-27T00:00:00.000Z"),
};

test("operation revalidation permits eligible starts and interrupted resumptions only", () => {
  const now = new Date("2026-11-28T00:00:00.000Z");
  assert.doesNotThrow(() => assertDeletionOperationClaim(waiting, waiting, now));
  assert.doesNotThrow(() => assertDeletionOperationClaim({ ...waiting, status: "processing" }, waiting, now));
  assert.doesNotThrow(() => assertDeletionOperationClaim({ ...waiting, status: "blocked" }, waiting, now));
  assert.throws(() => assertDeletionOperationClaim({ ...waiting, status: "completed" }, waiting, now), /not_resumable/u);
  assert.throws(() => assertDeletionOperationClaim({ ...waiting, manifestDigest: "b".repeat(64) }, waiting, now), /changed/u);
  assert.throws(() => assertDeletionOperationClaim({ ...waiting, waitUntil: new Date("2026-11-29T00:00:00.000Z") }, waiting, new Date("2026-11-28T00:00:00.000Z")), /waiting_period_incomplete/u);
});
