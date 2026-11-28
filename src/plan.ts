import { createHash } from "node:crypto";
import type {
  DependenciesEvidence,
  EnvironmentEvidence,
  ExperimentEvidence,
  FlagEvidence,
  GraduationPlan,
  HealthEvidence,
  PlanFileEntry,
  ReadinessInput,
  ReadinessReport,
  RepoGateway,
  FlagsmithClient,
  ServedState,
  TagEvidence,
} from "./types.js";

export interface BuildPlanInput {
  readinessInput: ReadinessInput;
  report: ReadinessReport;
  environment: string;
  environmentsChecked?: string[];
  files: PlanFileEntry[];
  affectedTests: string[];
}

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) out[key] = canonicalize(v);
    }
    return out;
  }
  return value;
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

export function computeEvidenceHash(input: ReadinessInput): string {
  const payload = {
    instance: {
      apiUrl: input.instance.apiUrl,
      organisationId: input.instance.organisationId,
      projectId: input.instance.projectId,
      environmentKey: input.instance.environmentKey,
    },
    flag: {
      id: input.flag.id,
      name: input.flag.name,
      type: input.flag.type,
      archived: input.flag.archived,
      tags: [...input.flag.tags].sort((a, b) => a.id - b.id),
      variants: [...input.flag.variants],
    },
    experiment: {
      id: input.experiment.id,
      status: input.experiment.status,
      variants: [...input.experiment.variants],
      controlVariant: input.experiment.controlVariant ?? null,
      resultsAvailable: input.experiment.resultsAvailable,
      srm: input.experiment.srm,
      srmPValue: input.experiment.srmPValue ?? null,
      sample: input.experiment.sample,
      asOf: input.experiment.asOf ?? null,
      isFinal: input.experiment.isFinal ?? false,
    },
    winner: input.winner,
    environments: [...input.environments]
      .sort((a, b) => a.key.localeCompare(b.key))
      .map((e) => ({
        key: e.key,
        enabled: e.enabled,
        served: e.served,
        segmentOverrides: e.segmentOverrides,
        identityOverrides: e.identityOverrides,
      })),
    dependencies: input.dependencies,
    health: input.health,
  };
  return sha256(canonicalJson(payload));
}

export function computePlanHash(
  planWithoutHash: Omit<GraduationPlan, "planHash">,
): string {
  return sha256(canonicalJson(planWithoutHash));
}

export function buildPlan(input: BuildPlanInput): GraduationPlan {
  if (input.report.decision === "BLOCKED") {
    throw new Error("Cannot build a graduation plan from a BLOCKED readiness report.");
  }
  if (!input.readinessInput.winner) {
    throw new Error("Cannot build a graduation plan without a winner.");
  }

  const basePlan: Omit<GraduationPlan, "planHash"> & {
    environmentsChecked?: string[];
  } = {
    version: 1,
    instance: { ...input.readinessInput.instance },
    flag: input.readinessInput.flag.name,
    experimentId: input.readinessInput.experiment.id,
    environment: input.environment,
    winner: input.readinessInput.winner,
    decision: input.report.decision,
    reasons: input.report.reasons.map((r) => ({
      ...r,
      details: [...r.details],
    })),
    unverified: [...input.report.unverified],
    evidenceHash: computeEvidenceHash(input.readinessInput),
    repo: {
      commit: input.readinessInput.code.commit,
      dirty: input.readinessInput.code.dirty,
    },
    files: input.files.map((f) => ({ ...f })),
    affectedTests: [...input.affectedTests],
    ...(input.environmentsChecked ? { environmentsChecked: input.environmentsChecked } : {}),
  };

  const planHash = computePlanHash(basePlan);
  return { ...basePlan, planHash };
}

export function renderDecisionRecord(plan: GraduationPlan): string {
  const winnerLabel =
    plan.winner.kind === "boolean"
      ? plan.winner.value
        ? "enabled (on)"
        : "disabled (off)"
      : `variant "${plan.winner.value}"`;

  const lines: string[] = [
    `# FlagGrad Decision Record: \`${plan.flag}\``,
    "",
    `- **Instance:** \`${plan.instance.apiUrl}\` (org \`${plan.instance.organisationId}\`, project \`${plan.instance.projectId}\`)`,
    `- **Experiment:** \`${plan.experimentId}\` (environment \`${plan.environment}\`)`,
    `- **Selected Winner:** ${winnerLabel}`,
    `- **Readiness Decision:** \`${plan.decision}\``,
    `- **Verified Scope:** \`${plan.repo.commit}\` (dirty: \`${plan.repo.dirty}\`)`,
    `- **Plan Hash:** \`${plan.planHash}\` (approval token: \`${plan.planHash.slice(0, 12)}\`)`,
    "",
    "## Readiness Reasons",
  ];

  if (plan.reasons.length === 0) {
    lines.push("- None (all machine-verifiable checks passed).");
  } else {
    for (const r of plan.reasons) {
      const ack = r.acknowledged ? "acknowledged" : "unacknowledged";
      const details = r.details.length > 0 ? ` [${r.details.join(", ")}]` : "";
      lines.push(`- \`${r.code}\` (${r.severity}, ${ack})${details}`);
    }
  }

  lines.push("", "## Unverified Assumptions");
  if (plan.unverified.length === 0) {
    lines.push("- None recorded.");
  } else {
    for (const u of plan.unverified) lines.push(`- ${u}`);
  }

  lines.push("", "## Modified Files");
  for (const f of plan.files) lines.push(`- \`${f.path}\``);

  lines.push("", "## Affected Tests (manual review required; unmodified)");
  if (plan.affectedTests.length === 0) {
    lines.push("- None detected.");
  } else {
    for (const t of plan.affectedTests) lines.push(`- \`${t}\``);
  }

  lines.push(
    "",
    "## Archival Notice",
    "Flag archival is a separate post-deploy step (`flaggrad archive --confirm-deployed`) and must only run after this migration is merged and deployed.",
  );

  return lines.join("\n");
}

function asRec(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

// Pure evidence extraction from FlagsmithClient responses (keeps plan.ts free of adapter imports per ADP-7)
async function fetchFreshEvidenceHash(
  plan: GraduationPlan,
  flagsmith: FlagsmithClient,
): Promise<string> {
  const envKey = plan.instance.environmentKey || plan.environment;
  const projectId = plan.instance.projectId;
  const extraEnvs = (plan as GraduationPlan & { environmentsChecked?: string[] })
    .environmentsChecked;
  const envKeys =
    extraEnvs && extraEnvs.length > 0 ? extraEnvs : [envKey];

  const [rawExp, rawRes, rawTags] = await Promise.all([
    flagsmith.getExperiment(envKey, plan.experimentId),
    flagsmith.getExperimentResults(envKey, plan.experimentId),
    flagsmith.listProjectTags(projectId),
  ]);

  const expRec = asRec(rawExp);
  const featFromExp = asRec(expRec?.feature);
  const featureId =
    typeof featFromExp?.id === "number" ? featFromExp.id : 0;

  let rawProjFeat: unknown = null;
  if (featureId > 0) {
    rawProjFeat = await flagsmith.getProjectFeature(projectId, featureId);
  } else {
    rawProjFeat = await flagsmith.getFeature(plan.flag);
  }

  const resolvedFeatId =
    typeof asRec(rawProjFeat)?.id === "number"
      ? (asRec(rawProjFeat)!.id as number)
      : featureId;

  const rawDeps =
    resolvedFeatId > 0
      ? await flagsmith.getFeatureDependents(envKey, resolvedFeatId)
      : { results: [] };

  let health: HealthEvidence = "not_checked";
  if (flagsmith.getFeatureHealthEvents && resolvedFeatId > 0) {
    try {
      const rawHealth = await flagsmith.getFeatureHealthEvents(projectId);
      if (Array.isArray(rawHealth)) {
        health = rawHealth.some(
          (ev) =>
            asRec(ev)?.feature === resolvedFeatId &&
            String(asRec(ev)?.type).toUpperCase() === "UNHEALTHY",
        )
          ? "unhealthy"
          : "healthy";
      }
    } catch {
      health = "not_checked";
    }
  }

  const rawFlags = await Promise.all(
    envKeys.map(async (k) => ({
      key: k,
      raw: await flagsmith.getFlagInEnvironment(plan.flag, k),
    })),
  );

  // Normalize flag
  const pf = asRec(rawProjFeat);
  const tagItems = Array.isArray(asRec(rawTags)?.results)
    ? (asRec(rawTags)!.results as unknown[])
    : Array.isArray(rawTags)
      ? rawTags
      : [];
  const tagMap = new Map<number, TagEvidence>();
  for (const t of tagItems) {
    const tr = asRec(t);
    if (tr && typeof tr.id === "number" && typeof tr.label === "string") {
      tagMap.set(tr.id, {
        id: tr.id,
        label: tr.label,
        isPermanent: Boolean(tr.is_permanent),
      });
    }
  }
  const fTypeRaw = typeof pf?.type === "string" ? pf.type.toUpperCase() : "";
  const fType: FlagEvidence["type"] =
    fTypeRaw === "MULTIVARIATE"
      ? "multivariate"
      : fTypeRaw === "STANDARD"
        ? "standard"
        : "unknown";
  const flagVariants: string[] = [];
  if (fType === "multivariate") {
    flagVariants.push("control");
    const opts = Array.isArray(pf?.multivariate_options)
      ? (pf!.multivariate_options as unknown[])
      : [];
    for (const o of opts) {
      const or = asRec(o);
      const k =
        typeof or?.key === "string" && or.key
          ? or.key
          : typeof or?.string_value === "string" && or.string_value
            ? or.string_value
            : typeof or?.id === "number"
              ? String(or.id)
              : null;
      if (k && !flagVariants.includes(k)) flagVariants.push(k);
    }
  } else if (fType === "standard") {
    flagVariants.push("on", "off");
  }
  const flagTags: TagEvidence[] = (Array.isArray(pf?.tags) ? (pf!.tags as unknown[]) : []).map(
    (entry) => {
      if (typeof entry === "number") {
        return tagMap.get(entry) ?? { id: entry, label: String(entry), isPermanent: false };
      }
      const tr = asRec(entry);
      return {
        id: typeof tr?.id === "number" ? tr.id : 0,
        label: typeof tr?.label === "string" ? tr.label : "",
        isPermanent: Boolean(tr?.is_permanent),
      };
    },
  );
  const flag: FlagEvidence = {
    id: resolvedFeatId,
    name: typeof pf?.name === "string" ? pf.name : plan.flag,
    type: fType,
    archived: typeof pf?.is_archived === "boolean" ? pf.is_archived : "unknown",
    tags: flagTags,
    variants: flagVariants,
  };

  // Normalize experiment
  const resObj = asRec(asRec(rawRes)?.results) ?? asRec(rawRes);
  const payload = asRec(resObj?.payload);
  const srmRaw = payload?.srm_p_value;
  const srm: ExperimentEvidence["srm"] =
    typeof srmRaw === "number"
      ? srmRaw < 0.001
        ? "fail"
        : "pass"
      : "unknown";

  let sample: ExperimentEvidence["sample"] = "unknown";
  const metrics = Array.isArray(payload?.metrics) ? (payload!.metrics as unknown[]) : null;
  if (metrics && metrics.length > 0) {
    let insufficient = false;
    for (const m of metrics) {
      const mr = asRec(m);
      const vs = asRec(mr?.variants);
      const inf = asRec(mr?.inference);
      if (!vs) {
        insufficient = true;
        continue;
      }
      const vals = Object.values(vs).map(asRec).filter(Boolean) as Record<string, unknown>[];
      if (vals.length < 2 || vals.some((s) => typeof s.n !== "number" || s.n < 50)) {
        insufficient = true;
      }
      if (inf && Object.values(inf).every((v) => v === null)) {
        insufficient = true;
      }
    }
    sample = insufficient ? "insufficient" : "sufficient";
  }

  const expStatusRaw = typeof expRec?.status === "string" ? expRec.status.toLowerCase() : "";
  const experiment: ExperimentEvidence = {
    id: String(expRec?.id ?? plan.experimentId),
    status:
      expStatusRaw === "completed"
        ? "completed"
        : expStatusRaw === "running" || expStatusRaw === "created" || expStatusRaw === "paused"
          ? "running"
          : "unknown",
    variants: flagVariants,
    ...(flagVariants.includes("control") ? { controlVariant: "control" } : {}),
    resultsAvailable: Boolean(payload),
    srm,
    srmPValue: typeof srmRaw === "number" ? srmRaw : null,
    sample,
    asOf: typeof resObj?.as_of === "string" ? resObj.as_of : null,
    isFinal: typeof resObj?.is_final === "boolean" ? resObj.is_final : false,
  };

  // Normalize environments
  const environments: EnvironmentEvidence[] = rawFlags.map(({ key, raw }) => {
    const fr = asRec(raw);
    if (!fr) {
      return {
        key,
        enabled: "unknown",
        served: { kind: "unknown" },
        segmentOverrides: "unknown",
        identityOverrides: { status: "not_enumerated" },
      };
    }
    const enabled: boolean | "unknown" =
      typeof fr.enabled === "boolean" ? fr.enabled : "unknown";
    const t = typeof fr.type === "string" ? fr.type.toLowerCase() : "";
    let served: ServedState = { kind: "unknown" };
    if (enabled === false) {
      served = { kind: "boolean", value: false };
    } else if (enabled === true) {
      if (t === "multivariate") {
        const vs = Array.isArray(fr.variants) ? (fr.variants as unknown[]) : [];
        const parsed = vs
          .map(asRec)
          .filter((x): x is Record<string, unknown> => x !== null)
          .map((x) => ({
            key:
              typeof x.key === "string" && x.key
                ? x.key
                : typeof x.value === "string" && x.value
                  ? x.value
                  : String(x.id ?? "unknown"),
            weight: typeof x.weight === "number" ? x.weight : 0,
          }));
        const sum = parsed.reduce((acc, v) => acc + v.weight, 0);
        const full = parsed.find((v) => v.weight === 100);
        served = full
          ? { kind: "variant", value: full.key }
          : sum === 0
            ? { kind: "variant", value: "control" }
            : { kind: "split" };
      } else if (t === "standard") {
        served = { kind: "boolean", value: true };
      }
    }
    return {
      key,
      enabled,
      served,
      segmentOverrides:
        typeof fr.segment_overrides === "number"
          ? fr.segment_overrides > 0
            ? "conflict"
            : "none"
          : "unknown",
      identityOverrides:
        typeof fr.identity_overrides === "number"
          ? { status: "enumerated", count: fr.identity_overrides }
          : { status: "not_enumerated" },
    };
  });

  const depItems = Array.isArray(asRec(rawDeps)?.results)
    ? (asRec(rawDeps)!.results as unknown[])
    : Array.isArray(rawDeps)
      ? rawDeps
      : null;
  const dependencies: DependenciesEvidence = !depItems
    ? { status: "unknown" }
    : depItems.length === 0
      ? { status: "none" }
      : {
          status: "dependents_present",
          dependents: depItems.map((d) => {
            const dr = asRec(d);
            const nf = asRec(dr?.feature);
            return typeof nf?.name === "string"
              ? nf.name
              : typeof dr?.name === "string"
                ? dr.name
                : String(dr?.id ?? "unknown");
          }),
        };

  return computeEvidenceHash({
    instance: plan.instance,
    flag,
    experiment,
    winner: plan.winner,
    environments,
    dependencies,
    health,
    code: {
      ref: "main",
      commit: plan.repo.commit,
      dirty: plan.repo.dirty,
      supportedCount: 1,
      uncertainRefs: [],
      repoDynamicFindings: [],
      testRefsCount: 0,
      applicableCodemodCount: 1,
    },
  });
}

export interface ApplyPlanOptions {
  plan: GraduationPlan;
  approveToken?: string;
  repo: RepoGateway;
  flagsmith: FlagsmithClient;
  recomputeEvidenceHash?: () => Promise<string>;
}

export interface ApplyPlanResult {
  ok: boolean;
  errorCode?: string;
  message?: string;
  writtenFiles?: string[];
}

export async function verifyAndApplyPlan(
  options: ApplyPlanOptions,
): Promise<ApplyPlanResult> {
  const { plan, approveToken, repo, flagsmith } = options;

  // 1. Plan integrity check (PLN-2)
  const { planHash, ...withoutHash } = plan;
  if (!planHash || computePlanHash(withoutHash) !== planHash) {
    return {
      ok: false,
      errorCode: "PLAN_TAMPERED",
      message: "Plan hash mismatch: graduation plan has been modified.",
    };
  }

  // 2. Approval token check (PLN-3)
  if (!approveToken || approveToken.trim().length === 0) {
    return {
      ok: false,
      errorCode: "APPROVAL_MISSING",
      message: "Missing --approve token for this graduation plan.",
    };
  }
  const expectedToken = planHash.slice(0, 12);
  if (approveToken.trim() !== expectedToken) {
    return {
      ok: false,
      errorCode: "APPROVAL_MISMATCH",
      message: `Approval token mismatch (expected ${expectedToken}).`,
    };
  }

  // 3. Decision readiness check (PLN-7)
  if (
    plan.decision !== "READY_FOR_CODEMOD" &&
    plan.decision !== "READY_AFTER_MANUAL_REVIEW"
  ) {
    return {
      ok: false,
      errorCode: "NOT_READY",
      message: `Plan decision is ${plan.decision}; cannot apply until all review reasons are acknowledged.`,
    };
  }

  // 4. Flagsmith drift check (PLN-4)
  const freshHash = options.recomputeEvidenceHash
    ? await options.recomputeEvidenceHash()
    : await fetchFreshEvidenceHash(plan, flagsmith);
  if (freshHash !== plan.evidenceHash) {
    return {
      ok: false,
      errorCode: "FLAGSMITH_DRIFT",
      message:
        "Flagsmith evidence or target instance/project changed since this plan was created.",
    };
  }

  // 5. Git repository state checks (PLN-5)
  if (await repo.isDirty()) {
    return {
      ok: false,
      errorCode: "REPO_DIRTY",
      message: "Working tree has uncommitted changes; clean tree required to apply plan.",
    };
  }

  const head = await repo.getHeadCommit();
  if (head !== plan.repo.commit) {
    return {
      ok: false,
      errorCode: "REPO_COMMIT_CHANGED",
      message: `HEAD commit changed (${plan.repo.commit} -> ${head}); regenerate plan.`,
    };
  }

  for (const entry of plan.files) {
    try {
      const current = await repo.readFile(entry.path);
      if (sha256(current) !== entry.beforeSha256) {
        return {
          ok: false,
          errorCode: "FILE_CHANGED",
          message: `File ${entry.path} changed since plan creation.`,
        };
      }
    } catch {
      return {
        ok: false,
        errorCode: "FILE_CHANGED",
        message: `File ${entry.path} is missing or unreadable.`,
      };
    }
  }

  // 6. Atomic multi-file write with rollback (PLN-9)
  await repo.writeFilesAtomic(
    plan.files.map((f) => ({ path: f.path, content: f.after })),
  );

  return {
    ok: true,
    writtenFiles: plan.files.map((f) => f.path),
  };
}
