import type { FlagEvidence, ScanResult } from "./types.js";

export interface ArchiveCheckInput {
  flag: FlagEvidence;
  ref: string;
  commit: string;
  filesScanned: number;
  scan: ScanResult;
  confirmDeployed: boolean;
  repoVerified: boolean;
}

export interface ArchiveCheckResult {
  allowed: boolean;
  refusalCode?:
    | "DEPLOY_NOT_CONFIRMED"
    | "REFERENCES_REMAIN"
    | "PROTECTED_FLAG"
    | "ALREADY_ARCHIVED"
    | "NO_REPOSITORY_VERIFIED";
  warnings: string[];
  scopeNote: string;
}

const PROTECTED_TAG_NAMES = new Set(["protected", "donotdelete", "permanent"]);

export function evaluateArchivePreconditions(
  input: ArchiveCheckInput,
): ArchiveCheckResult {
  const scopeNote = `Verified ${input.ref}@${input.commit} (${input.filesScanned} files scanned); other repositories and runtime clients were not verified.`;
  const warnings = input.scan.textMentions.map(
    (m) => `Text mention in ${m.file}:${m.line} (${m.kind})`,
  );

  if (!input.repoVerified) {
    return {
      allowed: false,
      refusalCode: "NO_REPOSITORY_VERIFIED",
      warnings,
      scopeNote,
    };
  }

  if (!input.confirmDeployed) {
    return {
      allowed: false,
      refusalCode: "DEPLOY_NOT_CONFIRMED",
      warnings,
      scopeNote,
    };
  }

  if (input.flag.archived === true || input.flag.archived === "unknown") {
    return {
      allowed: false,
      refusalCode: "ALREADY_ARCHIVED",
      warnings,
      scopeNote,
    };
  }

  const isProtected =
    input.flag.tags.status === "unknown" ||
    input.flag.tags.tags.some(
      (t) => t.isPermanent || PROTECTED_TAG_NAMES.has(t.label.toLowerCase()),
    );
  if (isProtected) {
    return {
      allowed: false,
      refusalCode: "PROTECTED_FLAG",
      warnings,
      scopeNote,
    };
  }

  if (
    input.scan.supportedRefs.length > 0 ||
    input.scan.uncertainRefs.length > 0 ||
    input.scan.testRefs.length > 0
  ) {
    return {
      allowed: false,
      refusalCode: "REFERENCES_REMAIN",
      warnings,
      scopeNote,
    };
  }

  return {
    allowed: true,
    warnings,
    scopeNote,
  };
}
