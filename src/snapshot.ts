import { createHash } from "node:crypto";
import type { InstanceIdentity, SrmSnapshot } from "./types.js";

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const k of Object.keys(rec).sort()) {
      sorted[k] = canonicalize(rec[k]);
    }
    return sorted;
  }
  return value;
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export interface BuildSnapshotInput {
  instance: InstanceIdentity;
  experimentId: string;
  results: {
    asOf: string | null;
    isFinal: boolean;
    srmPValue: number | null;
    exposures: Record<string, number>;
  };
  now?: () => Date;
}

export function computeSnapshotHash(
  snapshotWithoutHash: Omit<SrmSnapshot, "contentHash">,
): string {
  return sha256(canonicalJson(snapshotWithoutHash));
}

/**
 * Builds an integrity-hashed, instance-bound SRM evidence snapshot (`SNP-1`).
 */
export function buildSrmSnapshot(input: BuildSnapshotInput): SrmSnapshot {
  const clock = input.now ?? (() => new Date());
  const base: Omit<SrmSnapshot, "contentHash"> = {
    version: 1,
    instance: { ...input.instance },
    experimentId: input.experimentId,
    capturedAt: clock().toISOString(),
    results: {
      asOf: input.results.asOf,
      isFinal: input.results.isFinal,
      srmPValue: input.results.srmPValue,
      exposures: { ...input.results.exposures },
    },
  };
  return {
    ...base,
    contentHash: computeSnapshotHash(base),
  };
}

export type SnapshotVerification =
  | { valid: true; snapshot: SrmSnapshot }
  | { valid: false; reason: string };

/**
 * Verifies a snapshot's canonical hash and binding to instance/project/experiment (`SNP-2`).
 */
export function verifySrmSnapshot(
  raw: unknown,
  expected: { instance: InstanceIdentity; experimentId: string },
): SnapshotVerification {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { valid: false, reason: "snapshot payload is not an object" };
  }
  const snap = raw as Partial<SrmSnapshot>;
  if (
    snap.version !== 1 ||
    !snap.instance ||
    typeof snap.contentHash !== "string" ||
    !snap.results
  ) {
    return { valid: false, reason: "snapshot missing required fields" };
  }

  const { contentHash, ...withoutHash } = snap as SrmSnapshot;
  if (computeSnapshotHash(withoutHash) !== contentHash) {
    return { valid: false, reason: "snapshot contentHash mismatch (tampered or corrupt)" };
  }

  if (
    snap.instance.apiUrl !== expected.instance.apiUrl ||
    snap.instance.organisationId !== expected.instance.organisationId ||
    snap.instance.projectId !== expected.instance.projectId
  ) {
    return {
      valid: false,
      reason: "snapshot bound to a different Flagsmith instance/organisation/project",
    };
  }

  if (snap.experimentId !== expected.experimentId) {
    return {
      valid: false,
      reason: `snapshot belongs to experiment ${snap.experimentId}, expected ${expected.experimentId}`,
    };
  }

  return { valid: true, snapshot: snap as SrmSnapshot };
}
