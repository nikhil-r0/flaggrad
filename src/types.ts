export type Decision =
  | "BLOCKED"
  | "NEEDS_REVIEW"
  | "READY_AFTER_MANUAL_REVIEW"
  | "READY_FOR_CODEMOD";

export type ReasonSeverity = "block" | "review";

export type ReasonCode =
  | "EXPERIMENT_NOT_FOUND"
  | "EXPERIMENT_RUNNING"
  | "EXPERIMENT_STATUS_UNKNOWN"
  | "EXPERIMENT_FLAG_MISMATCH"
  | "RESULTS_UNAVAILABLE"
  | "SRM_FAILED"
  | "SRM_UNKNOWN"
  | "SAMPLE_INSUFFICIENT"
  | "SAMPLE_UNKNOWN"
  | "PROTECTED_FLAG"
  | "WINNER_MISSING"
  | "WINNER_INVALID"
  | "ALREADY_ARCHIVED"
  | "NO_CODE_REFERENCES"
  | "NO_APPLICABLE_CODEMOD"
  | "ENVIRONMENT_NOT_FOUND"
  | "HEALTH_UNHEALTHY"
  | "ENV_DISAGREEMENT"
  | "ENV_STATE_UNKNOWN"
  | "SEGMENT_OVERRIDES_PRESENT"
  | "SEGMENT_OVERRIDES_UNKNOWN"
  | "IDENTITY_OVERRIDES_NOT_ENUMERATED"
  | "IDENTITY_OVERRIDES_PRESENT"
  | "DEPENDENTS_PRESENT"
  | "DEPENDENCIES_UNKNOWN"
  | "UNCERTAIN_REFERENCES";

export interface Reason {
  code: ReasonCode;
  severity: ReasonSeverity;
  acknowledged: boolean;
  details: string[];
}

export type Winner =
  | { kind: "boolean"; value: boolean }
  | { kind: "variant"; value: string };

export interface InstanceIdentity {
  apiUrl: string;
  organisationId: string;
  projectId: string;
  environmentKey: string;
}

export interface TagEvidence {
  id: number;
  label: string;
  isPermanent: boolean;
}

export type TagEvidenceResult =
  | { status: "verified"; tags: TagEvidence[] }
  | { status: "unknown"; reason: string };

export interface FlagEvidence {
  id: number;
  name: string;
  type: "standard" | "multivariate" | "unknown";
  archived: boolean | "unknown";
  tags: TagEvidenceResult;
  variants: string[];
  controlValue?: string | number | boolean | null;
}

export type ExperimentStatusEvidence =
  | "completed"
  | "running"
  | "not_found"
  | "unknown";

export type SrmStatus = "pass" | "fail" | "unknown";
export type SampleStatus = "sufficient" | "insufficient" | "unknown";

export interface ExperimentEvidence {
  id: string;
  featureId?: number;
  featureName?: string;
  status: ExperimentStatusEvidence;
  variants: string[];
  controlVariant?: string;
  resultsAvailable: boolean;
  srm: SrmStatus;
  srmPValue?: number | null;
  sample: SampleStatus;
  asOf?: string | null;
  isFinal?: boolean;
  fetchedAt?: string;
}

export type ServedState =
  | { kind: "boolean"; value: boolean }
  | { kind: "variant"; value: string }
  | { kind: "split" }
  | { kind: "unknown" };

export type SegmentOverrideEvidence = "none" | "aligned" | "present" | "unknown";

export type IdentityOverridesEvidence =
  | { status: "enumerated"; count: number }
  | { status: "not_enumerated" };

export interface EnvironmentEvidence {
  key: string;
  name?: string;
  enabled: boolean | "unknown";
  served: ServedState;
  segmentOverrides: SegmentOverrideEvidence;
  identityOverrides: IdentityOverridesEvidence;
}

export type DependenciesEvidence =
  | { status: "none" }
  | { status: "dependents_present"; dependents: string[] }
  | { status: "unknown" };

export type HealthEvidence = "healthy" | "unhealthy" | "not_checked";

export type SupportedRefKind =
  | "boolean_if"
  | "boolean_ternary"
  | "variant_ternary";

export interface SupportedReference {
  file: string;
  line: number;
  kind: SupportedRefKind;
  method: string;
  start: number;
  end: number;
  comparedLiteral?: string;
  operator?: "===" | "!==";
}

export type UncertainReason =
  | "dynamic_key"
  | "negated_condition"
  | "compound_condition"
  | "unsupported_condition_shape"
  | "early_return_form"
  | "react_hook"
  | "unclassified_literal"
  | "unparseable_file"
  | "winner_kind_mismatch";

export type ScanFinding =
  | {
      scope: "flag";
      flagKey: string;
      file: string;
      line: number;
      reason: UncertainReason;
      snippet?: string;
    }
  | {
      scope: "repository";
      file: string;
      line: number;
      reason: "unresolved_dynamic_flag_access";
      snippet?: string;
    };

export interface TextMention {
  file: string;
  line: number;
  kind: "comment" | "non_source";
}

export interface ScanResult {
  flagKey: string;
  filesScanned: number;
  supportedRefs: SupportedReference[];
  uncertainRefs: Extract<ScanFinding, { scope: "flag" }>[];
  repoDynamicFindings: Extract<ScanFinding, { scope: "repository" }>[];
  testRefs: Array<SupportedReference | Extract<ScanFinding, { scope: "flag" }>>;
  textMentions: TextMention[];
}

export interface CodeEvidence {
  ref: string;
  commit: string;
  dirty: boolean;
  supportedCount: number;
  uncertainRefs: Extract<ScanFinding, { scope: "flag" }>[];
  repoDynamicFindings: Extract<ScanFinding, { scope: "repository" }>[];
  testRefsCount: number;
  applicableCodemodCount: number;
}

export interface ReadinessInput {
  instance: InstanceIdentity;
  flag: FlagEvidence;
  experiment: ExperimentEvidence;
  winner: Winner | null;
  environments: EnvironmentEvidence[];
  relevantEnvironments?: string[];
  dependencies: DependenciesEvidence;
  health: HealthEvidence;
  code: CodeEvidence;
  acknowledged?: ReasonCode[];
}

export interface ReadinessReport {
  decision: Decision;
  reasons: Reason[];
  unverified: string[];
  notes: string[];
}

export interface SourceFileInput {
  path: string;
  content: string;
}

export interface CodemodEdit {
  kind: SupportedRefKind;
  line: number;
  start: number;
  end: number;
}

export interface CodemodSkipped {
  kind: SupportedRefKind | UncertainReason;
  line: number;
  reason: UncertainReason;
}

export interface CodemodResult {
  output: string;
  changed: boolean;
  applied: CodemodEdit[];
  skipped: CodemodSkipped[];
}

export interface PlanFileEntry {
  path: string;
  beforeSha256: string;
  after: string;
  afterSha256: string;
}

export interface GraduationPlan {
  version: 1;
  instance: InstanceIdentity;
  flag: string;
  experimentId: string;
  environment: string;
  winner: Winner;
  decision: Exclude<Decision, "BLOCKED">;
  reasons: Reason[];
  unverified: string[];
  evidenceHash: string;
  repo: { commit: string; dirty: boolean };
  files: PlanFileEntry[];
  affectedTests: string[];
  planHash: string;
}

export interface RepoGateway {
  getHeadCommit(): Promise<string>;
  isDirty(): Promise<boolean>;
  listWorkingTreeFiles(): Promise<SourceFileInput[]>;
  listRefFiles(ref: string): Promise<{ commit: string; files: SourceFileInput[] }>;
  readFile(relPath: string): Promise<string>;
  writeFilesAtomic(writes: Array<{ path: string; content: string }>): Promise<void>;
}

export interface FlagsmithClient {
  getCliVersion(): Promise<string>;
  getFeature(name: string): Promise<unknown>;
  listFeatures(opts?: { includeArchived?: boolean }): Promise<unknown>;
  getProjectFeature(projectId: string, featureId: number): Promise<unknown>;
  listProjectTags(projectId: string): Promise<unknown>;
  getFlagInEnvironment(feature: string, envKey: string): Promise<unknown>;
  getExperiment(envKey: string, experimentId: string): Promise<unknown>;
  getExperimentResults(envKey: string, experimentId: string): Promise<unknown>;
  getFeatureDependents(envKey: string, featureId: number): Promise<unknown>;
  getFeatureHealthEvents?(projectId: string): Promise<unknown>;
  archiveFeature(name: string): Promise<void>;
}

export interface CliEnvelope {
  ok: boolean;
  command: string;
  exitCode: number;
  decision?: Decision;
  reasons?: Reason[];
  notes?: string[];
  plan?: {
    file?: string;
    token: string;
    planHash: string;
    files: string[];
    affectedTests: string[];
    diff?: string[];
  };
  experiment?: unknown;
  archive?: {
    archived: boolean;
    ref: string;
    commit: string;
    filesScanned: number;
    warnings: string[];
    scopeNote: string;
  };
  error?: {
    code: string;
    message: string;
  };
}
