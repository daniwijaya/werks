import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { privacyDeletionGrants } from "../db/schema.ts";
import type { getDatabase } from "../db/client.ts";

type GrantWriter = Pick<ReturnType<typeof getDatabase>["db"], "update">;

/** Atomic consume: exactly one concurrent caller can consume a fresh, unexpired grant. */
export async function consumeDeletionGrant(db: GrantWriter, tokenHash: string) {
  const [consumed] = await db.update(privacyDeletionGrants).set({ consumedAt: sql`now()` }).where(and(
    eq(privacyDeletionGrants.tokenHash, tokenHash),
    isNull(privacyDeletionGrants.consumedAt),
    gt(privacyDeletionGrants.expiresAt, sql`now()`),
  )).returning({ id: privacyDeletionGrants.id });
  return Boolean(consumed);
}
