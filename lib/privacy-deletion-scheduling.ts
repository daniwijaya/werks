export const DELETION_SCHEDULING_DIAGNOSTICS = {
  confirmationMismatch: "SCHEDULING_CONFIRMATION_PHRASE_MISMATCH",
  manifestChanged: "SCHEDULING_MANIFEST_INVALID_OR_CHANGED",
  transactionFailure: "SCHEDULING_DATABASE_TRANSACTION_FAILURE",
  operationCreationFailure: "SCHEDULING_OPERATION_CREATION_FAILURE",
  auditInsertionFailure: "SCHEDULING_AUDIT_EVENT_INSERTION_FAILURE",
} as const;

export type DeletionSchedulingDiagnosticCode = typeof DELETION_SCHEDULING_DIAGNOSTICS[keyof typeof DELETION_SCHEDULING_DIAGNOSTICS];

export class DeletionSchedulingError extends Error {
  readonly diagnosticCode: DeletionSchedulingDiagnosticCode;

  constructor(diagnosticCode: DeletionSchedulingDiagnosticCode) {
    super(diagnosticCode);
    this.name = "DeletionSchedulingError";
    this.diagnosticCode = diagnosticCode;
  }
}

export function assertSchedulingConfirmation(expected: string, supplied: string) {
  if (supplied !== expected) {
    throw new DeletionSchedulingError(DELETION_SCHEDULING_DIAGNOSTICS.confirmationMismatch);
  }
}

export type ScheduleOperationInput = {
  requestId: string;
  targetUserId: string;
  adminUserId: string;
  manifestDigest: string;
  waitMs: number;
};

export type ScheduleOperationTransaction = {
  lockTarget(targetUserId: string): Promise<void>;
  getManifestDigest(requestId: string, targetUserId: string): Promise<string>;
  getDatabaseTime(targetUserId: string): Promise<Date>;
  createOperation(input: ScheduleOperationInput & { createdAt: Date; waitUntil: Date }): Promise<string>;
  insertWaitingAudit(input: { adminUserId: string; requestId: string; operationId: string }): Promise<void>;
};

export type ScheduleOperationStore = {
  transaction<T>(work: (tx: ScheduleOperationTransaction) => Promise<T>): Promise<T>;
};

/** Keep manifest validation, operation creation, and its audit event in one atomic transaction. */
export async function scheduleDeletionOperation(store: ScheduleOperationStore, input: ScheduleOperationInput) {
  if (!/^[a-f0-9]{64}$/i.test(input.manifestDigest)) {
    throw new DeletionSchedulingError(DELETION_SCHEDULING_DIAGNOSTICS.manifestChanged);
  }

  try {
    return await store.transaction(async (tx) => {
      await tx.lockTarget(input.targetUserId);
      const currentDigest = await tx.getManifestDigest(input.requestId, input.targetUserId);
      if (!/^[a-f0-9]{64}$/i.test(currentDigest) || currentDigest !== input.manifestDigest) {
        throw new DeletionSchedulingError(DELETION_SCHEDULING_DIAGNOSTICS.manifestChanged);
      }

      const createdAt = await tx.getDatabaseTime(input.targetUserId);
      if (!(createdAt instanceof Date) || !Number.isFinite(createdAt.getTime())) {
        throw new DeletionSchedulingError(DELETION_SCHEDULING_DIAGNOSTICS.transactionFailure);
      }
      const waitUntil = new Date(createdAt.getTime() + input.waitMs);

      let operationId: string;
      try {
        operationId = await tx.createOperation({ ...input, createdAt, waitUntil });
        if (!operationId) throw new Error("missing operation id");
      } catch {
        throw new DeletionSchedulingError(DELETION_SCHEDULING_DIAGNOSTICS.operationCreationFailure);
      }

      try {
        await tx.insertWaitingAudit({ adminUserId: input.adminUserId, requestId: input.requestId, operationId });
      } catch {
        throw new DeletionSchedulingError(DELETION_SCHEDULING_DIAGNOSTICS.auditInsertionFailure);
      }

      return { operationId, createdAt, waitUntil };
    });
  } catch (error) {
    if (error instanceof DeletionSchedulingError) throw error;
    throw new DeletionSchedulingError(DELETION_SCHEDULING_DIAGNOSTICS.transactionFailure);
  }
}
