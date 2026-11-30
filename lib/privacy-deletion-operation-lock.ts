import postgres from "postgres";

/**
 * Hold a PostgreSQL session advisory lock for the full execution callback.
 * Use the direct Neon connection: transaction-pooler sessions cannot safely
 * own a lock that must survive multiple transactions and external I/O.
 */
export async function withDeletionOperationLock<T>(directUrl: string, operationId: string, run: (assertHeld: () => Promise<void>) => Promise<T>) {
  const client = postgres(directUrl, { max: 1, connect_timeout: 10, idle_timeout: 0, ssl: "require" });
  let connection: Awaited<ReturnType<typeof client.reserve>> | undefined;
  const lockName = `privacy-deletion-operation:${operationId}`;
  let acquired = false;
  let backendPid: number | undefined;

  try {
    const reserved = await client.reserve();
    connection = reserved;
    const [lock] = await reserved`SELECT pg_try_advisory_lock(hashtextextended(${lockName}, 0)) AS acquired, pg_backend_pid() AS pid`;
    if (!lock?.acquired) throw new Error("deletion_execution_already_active");
    acquired = true;
    backendPid = Number(lock.pid);

    const assertHeld = async () => {
      const [session] = await reserved`
        WITH lock_key AS (SELECT hashtextextended(${lockName}, 0) AS value)
        SELECT pg_backend_pid() AS pid, EXISTS (
          SELECT 1 FROM pg_locks, lock_key
          WHERE locktype = 'advisory'
            AND pid = pg_backend_pid()
            AND granted
            AND objsubid = 1
            AND classid = ((lock_key.value >> 32) & 4294967295)::oid
            AND objid = (lock_key.value & 4294967295)::oid
        ) AS lock_held`;
      if (!session || Number(session.pid) !== backendPid || !session.lock_held) throw new Error("deletion_execution_lock_lost");
    };

    return await run(assertHeld);
  } finally {
    if (acquired) {
      try { await connection!`SELECT pg_advisory_unlock(hashtextextended(${lockName}, 0))`; }
      catch { /* Releasing the reserved connection also closes a lost session and its lock. */ }
    }
    connection?.release();
    await client.end({ timeout: 2 });
  }
}
