import { createHash } from "node:crypto";

export const RETENTION_DEV_ENDPOINTS = {
  directHost: "ep-weathered-violet-bibak9sd.c-5.ap-southeast-1.aws.neon.tech",
  pooledHost: "ep-weathered-violet-bibak9sd-pooler.c-5.ap-southeast-1.aws.neon.tech",
  database: "neondb",
} as const;

export function validateRetentionDatabaseTarget(directUrl: string | undefined, pooledUrl: string | undefined) {
  const valid = (value: string | undefined, hostname: string) => {
    if (!value) return false;
    try {
      const url = new URL(value);
      return ["postgres:", "postgresql:"].includes(url.protocol)
        && url.hostname === hostname
        && url.pathname === `/${RETENTION_DEV_ENDPOINTS.database}`;
    } catch { return false; }
  };
  return valid(directUrl, RETENTION_DEV_ENDPOINTS.directHost)
    && valid(pooledUrl, RETENTION_DEV_ENDPOINTS.pooledHost);
}

export type RetentionPreviewRow = {
  id: string;
  kind: string;
  triggerAt: Date | string;
  holdReasons: string[];
  dependentCounts: Record<string, number>;
  legalHoldReviewRequired?: boolean;
  relatedReferences?: string[];
};

export type RetentionPreviewGroup = {
  kind: string;
  eligibleCount: number;
  heldCount: number;
  eligibleTriggerRange: { earliest: string; latest: string } | null;
  heldTriggerRange: { earliest: string; latest: string } | null;
  dependentRecordCounts: Record<string, number>;
  holdReasonCounts: Record<string, number>;
  legalHoldReviewRequiredCount: number;
};

export function buildRetentionPreview(rows: RetentionPreviewRow[], now: Date, knownKinds: string[] = []) {
  const groups = new Map<string, RetentionPreviewGroup>();
  const eligibleIdentities: string[] = [];
  let eligibleCount = 0;
  let heldCount = 0;

  for (const kind of knownKinds) groups.set(kind, {
    kind, eligibleCount: 0, heldCount: 0, eligibleTriggerRange: null, heldTriggerRange: null,
    dependentRecordCounts: {}, holdReasonCounts: {}, legalHoldReviewRequiredCount: 0,
  });

  for (const row of rows) {
    const trigger = new Date(row.triggerAt);
    if (Number.isNaN(trigger.getTime()) || trigger > now) continue;
    const held = row.holdReasons.length > 0;
    const group = groups.get(row.kind) ?? {
      kind: row.kind,
      eligibleCount: 0,
      heldCount: 0,
      eligibleTriggerRange: null,
      heldTriggerRange: null,
      dependentRecordCounts: {},
      holdReasonCounts: {},
      legalHoldReviewRequiredCount: 0,
    };
    const rangeKey = held ? "heldTriggerRange" : "eligibleTriggerRange";
    const currentRange = group[rangeKey];
    const iso = trigger.toISOString();
    group[rangeKey] = currentRange
      ? { earliest: currentRange.earliest < iso ? currentRange.earliest : iso, latest: currentRange.latest > iso ? currentRange.latest : iso }
      : { earliest: iso, latest: iso };
    for (const [name, count] of Object.entries(row.dependentCounts)) {
      group.dependentRecordCounts[name] = (group.dependentRecordCounts[name] ?? 0) + Math.max(0, count);
    }
    if (row.legalHoldReviewRequired) group.legalHoldReviewRequiredCount += 1;
    if (held) {
      group.heldCount += 1;
      heldCount += 1;
      for (const reason of new Set(row.holdReasons)) group.holdReasonCounts[reason] = (group.holdReasonCounts[reason] ?? 0) + 1;
    } else {
      group.eligibleCount += 1;
      eligibleCount += 1;
      eligibleIdentities.push(`${row.kind}:${row.id}`);
    }
    groups.set(row.kind, group);
  }

  const candidateIdentityDigest = createHash("sha256")
    .update(eligibleIdentities.sort().join("\n"))
    .digest("hex");
  return {
    evaluatedAt: now.toISOString(),
    eligibleCount,
    heldCount,
    candidateIdentityDigest,
    groups: [...groups.values()].sort((a, b) => a.kind.localeCompare(b.kind)),
  };
}
