export type DeletionOperationSnapshot = {
  id: string;
  requestId: string;
  targetUserId: string | null;
  adminUserId: string | null;
  status: string;
  manifestDigest: string;
  waitUntil: Date;
};

/** Validate the operation after its row is locked, immediately before grant creation. */
export function assertDeletionOperationClaim(current: DeletionOperationSnapshot | undefined, expected: DeletionOperationSnapshot, now: Date) {
  if (!current || current.id !== expected.id || current.requestId !== expected.requestId
      || current.targetUserId !== expected.targetUserId || current.adminUserId !== expected.adminUserId
      || current.manifestDigest !== expected.manifestDigest) {
    throw new Error("deletion_operation_changed");
  }
  if (!["waiting", "processing", "blocked"].includes(current.status)) throw new Error("deletion_operation_not_resumable");
  if (current.status === "waiting" && current.waitUntil.getTime() > now.getTime()) throw new Error("deletion_waiting_period_incomplete");
}
