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

export function evaluateArchivePreconditions(
  _input: ArchiveCheckInput,
): ArchiveCheckResult {
  throw new Error("Not implemented: evaluateArchivePreconditions");
}
