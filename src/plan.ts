import type {
  GraduationPlan,
  PlanFileEntry,
  ReadinessInput,
  ReadinessReport,
  RepoGateway,
  FlagsmithClient,
} from "./types.js";

export interface BuildPlanInput {
  readinessInput: ReadinessInput;
  report: ReadinessReport;
  environment: string;
  files: PlanFileEntry[];
  affectedTests: string[];
}

export function computeEvidenceHash(_input: ReadinessInput): string {
  throw new Error("Not implemented: computeEvidenceHash");
}

export function computePlanHash(
  _planWithoutHash: Omit<GraduationPlan, "planHash">,
): string {
  throw new Error("Not implemented: computePlanHash");
}

export function buildPlan(_input: BuildPlanInput): GraduationPlan {
  throw new Error("Not implemented: buildPlan");
}

export function renderDecisionRecord(_plan: GraduationPlan): string {
  throw new Error("Not implemented: renderDecisionRecord");
}

export interface ApplyPlanOptions {
  plan: GraduationPlan;
  approveToken?: string;
  repo: RepoGateway;
  flagsmith: FlagsmithClient;
}

export interface ApplyPlanResult {
  ok: boolean;
  errorCode?: string;
  message?: string;
  writtenFiles?: string[];
}

export async function verifyAndApplyPlan(
  _options: ApplyPlanOptions,
): Promise<ApplyPlanResult> {
  throw new Error("Not implemented: verifyAndApplyPlan");
}
