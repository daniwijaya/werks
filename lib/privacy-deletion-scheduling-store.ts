import { eq, sql } from "drizzle-orm";
import type { getDatabase } from "../db/client.ts";
import { privacyAdminAuthEvents, privacyDeletionOperations, users } from "../db/schema.ts";
import { collectDeletionManifest } from "./privacy-deletion-manifest.ts";
import type { ScheduleOperationStore } from "./privacy-deletion-scheduling.ts";

type Database = ReturnType<typeof getDatabase>["db"];
type StoreOptions = {
  /** Test-only constraint injection; omit this option in all application paths. */
  auditEventTypeOverride?: string;
  onAuditInsertError?: (sanitizedPostgresCode: string | null) => void;
};

function sanitizedPostgresCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null) return null;
  if ("code" in error && typeof error.code === "string") return error.code;
  if ("cause" in error) return sanitizedPostgresCode(error.cause);
  return null;
}

/** The production scheduling adapter. Keep the target lock, DB clock, operation, and audit in one transaction. */
export function createDatabaseDeletionSchedulingStore(db: Database, options: StoreOptions = {}): ScheduleOperationStore {
  return {
    transaction: (work) => db.transaction((tx) => work({
      lockTarget: async (targetUserId) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`community-account:${targetUserId}`}, 0))`);
      },
      getManifestDigest: async (requestId, targetUserId) => {
        const current = await collectDeletionManifest(tx, requestId, targetUserId);
        return current.manifestDigest;
      },
      getDatabaseTime: async (targetUserId) => {
        // Raw SQL expressions use Drizzle's no-op decoder here: postgres-js returns
        // the timestamptz as a string even though the TypeScript generic says Date.
        // Keep the field aliased and convert the driver value explicitly.
        const [row] = await tx.select({ databaseNow: sql<string>`now()`.as("database_now") })
          .from(users).where(eq(users.id, targetUserId)).limit(1);
        const databaseNow = row ? new Date(row.databaseNow) : null;
        if (!databaseNow || !Number.isFinite(databaseNow.getTime())) throw new Error("database_clock_unavailable");
        return databaseNow;
      },
      createOperation: async (input) => {
        const [operation] = await tx.insert(privacyDeletionOperations).values({
          requestId: input.requestId, targetUserId: input.targetUserId, adminUserId: input.adminUserId,
          manifestDigest: input.manifestDigest, status: "waiting", waitUntil: input.waitUntil,
          createdAt: input.createdAt, updatedAt: input.createdAt,
        }).returning({ id: privacyDeletionOperations.id });
        return operation?.id ?? "";
      },
      insertWaitingAudit: async ({ adminUserId: actorUserId, requestId, operationId }) => {
        try {
          await tx.insert(privacyAdminAuthEvents).values({
            actorUserId, requestId, operationId,
            eventType: options.auditEventTypeOverride ?? "deletion_waiting_period_started",
            reasonCode: "totp_verified",
          });
        } catch (error) {
          options.onAuditInsertError?.(sanitizedPostgresCode(error));
          throw error;
        }
      },
    })),
  };
}
