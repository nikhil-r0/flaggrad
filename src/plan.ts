import { createHash } from "node:crypto";
import type {
  ConversionEventReference,
  DependenciesEvidence,
  EnvironmentEvidence,
  ExperimentEvidence,
  FlagEvidence,
  FlagsmithClient,
  GraduationPlan,
  HealthEvidence,
  PlanFileEntry,
  ReadinessInput,
  ReadinessReport,
  RepoGateway,
  ServedState,
  SrmSnapshot,
  TagEvidence,
  VariationSpec,
} from "./types.js";

export interface BuildPlanInput {
  readinessInput: ReadinessInput;
  report: ReadinessReport;
  environment: string;
  environmentsChecked?: string[];
  files: PlanFileEntry[];
  affectedTests: string[];
  conversionEvents?: ConversionEventReference[];
  ttlHours?: number;
  now?: () => Date;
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
      environmentId: input.instance.environmentId,
    },
    flag: {
      id: input.flag.id,
      name: input.flag.name,
      type: input.flag.type,
      archived: input.flag.archived,
      tags:
        input.flag.tags.status === "verified"
          ? {
              status: "verified",
              tags: [...input.flag.tags.tags].sort((a, b) => a.id - b.id),
            }
          : input.flag.tags,
      variants: [...input.flag.variants],
      ...(input.flag.variations ? { variations: input.flag.variations } : {}),
    },
    experiment: {
      id: input.experiment.id,
      featureId: input.experiment.featureId ?? null,
      featureName: input.experiment.featureName ?? null,
      status: input.experiment.status,
      variants: [...input.experiment.variants],
      controlVariant: input.experiment.controlVariant ?? null,
      rolloutDecision: input.experiment.rolloutDecision ?? null,
      rolloutKey: input.experiment.rolloutKey ?? null,
      resultsAvailable: input.experiment.resultsAvailable,
      srm: input.experiment.srm,
      srmPValue: input.experiment.srmPValue ?? null,
      sample: input.experiment.sample,
      asOf: input.experiment.asOf ?? null,
      isFinal: input.experiment.isFinal ?? "unknown",
    },
    srmSnapshotHash: input.snapshot?.contentHash ?? null,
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

  const clock = input.now ?? (() => new Date());
  const createdDate = clock();
  const ttlHours = input.ttlHours ?? 24;
  const expiresDate = new Date(createdDate.getTime() + ttlHours * 3600_000);

  const basePlan: Omit<GraduationPlan, "planHash"> = {
    version: 2,
    instance: { ...input.readinessInput.instance },
    flag: input.readinessInput.flag.name,
    experimentId: input.readinessInput.experiment.id,
    environment: input.environment,
    ...(input.environmentsChecked ? { environmentsChecked: input.environmentsChecked } : {}),
    winner: input.readinessInput.winner,
    decision: input.report.decision,
    reasons: input.report.reasons.map((r) => ({
      ...r,
      details: [...r.details],
    })),
    unverified: [...input.report.unverified],
    srmSource: input.report.srmSource,
    evidenceHash: computeEvidenceHash(input.readinessInput),
    repo: {
      commit: input.readinessInput.code.commit,
      dirty: input.readinessInput.code.dirty,
    },
    files: input.files.map((f) => ({ ...f })),
    affectedTests: [...input.affectedTests],
    ...(input.conversionEvents && input.conversionEvents.length > 0
      ? {
          conversionEvents: [...input.conversionEvents]
            .map((c) => ({ ...c }))
            .sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line),
        }
      : {}),
    createdAt: createdDate.toISOString(),
    expiresAt: expiresDate.toISOString(),
  };

  const planHash = computePlanHash(basePlan);
  return { ...basePlan, planHash };
}

export interface DecisionRecordVerifyInfo {
  command: string;
  passed: boolean;
  exitCode?: number | null;
}

export function renderDecisionRecord(
  plan: GraduationPlan,
  verifyInfo?: DecisionRecordVerifyInfo,
): string {
  const winnerLabel =
    plan.winner.kind === "boolean"
      ? plan.winner.enabled
        ? "enabled (on)"
        : "disabled (off)"
      : `key "${plan.winner.key}" (value: ${JSON.stringify(plan.winner.value)})`;

  const lines: string[] = [
    `# FlagGrad Decision Record: \`${plan.flag}\``,
    "",
    `- **Instance:** \`${plan.instance.apiUrl}\` (org \`${plan.instance.organisationId}\`, project \`${plan.instance.projectId}\`, envId \`${plan.instance.environmentId}\`)`,
    `- **Experiment:** \`${plan.experimentId}\` (environment \`${plan.environment}\`)`,
    `- **Selected Winner:** ${winnerLabel}`,
    `- **Readiness Decision:** \`${plan.decision}\``,
    `- **SRM Source:** \`${plan.srmSource}\``,
    `- **Verified Scope:** \`${plan.repo.commit}\` (dirty: \`${plan.repo.dirty}\`)`,
    `- **Plan Hash / Expires:** \`${plan.planHash}\` (approval token: \`${plan.planHash.slice(0, 12)}\`, expires \`${plan.expiresAt}\`)`,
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

  if (plan.conversionEvents && plan.conversionEvents.length > 0) {
    lines.push("", "## Conversion Events (Preserved Untouched)");
    for (const c of plan.conversionEvents) {
      lines.push(
        `- \`${c.eventName ?? "<dynamic>"}\` via \`${c.method}\` (\`${c.file}:${c.line}\`)`,
      );
    }
  }

  if (verifyInfo) {
    lines.push(
      "",
      "## Verification",
      `- Command: \`${verifyInfo.command}\` — **${verifyInfo.passed ? "PASSED" : `FAILED (exit ${verifyInfo.exitCode ?? 1})`}**`,
    );
  }

  lines.push(
    "",
    "## Revert & Archival Notice",
    `- **Revert:** \`git revert ${plan.repo.commit}\` (the flag stays unarchived until the archive step runs).`,
    "- **Archival:** Flag archival is a separate post-deploy step (`flaggrad archive --confirm-deployed`) and must only run after this migration is merged and deployed.",
  );

  return lines.join("\n");
}

function asRec(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

interface EnvCatalogEntry {
  id: string;
  name: string;
  apiKey: string;
}

function parseEnvCatalog(rawEnvs: unknown): EnvCatalogEntry[] {
  const list = Array.isArray(rawEnvs)
    ? rawEnvs
    : Array.isArray(asRec(rawEnvs)?.results)
      ? (asRec(rawEnvs)!.results as unknown[])
      : [];
  const out: EnvCatalogEntry[] = [];
  for (const item of list) {
    const r = asRec(item);
    if (!r || typeof r.api_key !== "string") continue;
    out.push({
      id: typeof r.id === "number" || typeof r.id === "string" ? String(r.id) : r.api_key,
      name: typeof r.name === "string" ? r.name : String(r.id ?? r.api_key),
      apiKey: r.api_key,
    });
  }
  return out;
}

function resolveEnvApiKeyAndLabel(
  ref: string,
  catalog: EnvCatalogEntry[],
): { apiKey: string; label: string } {
  const lower = ref.toLowerCase();
  const match = catalog.find(
    (e) =>
      e.id.toLowerCase() === lower ||
      e.name.toLowerCase() === lower ||
      e.apiKey === ref,
  );
  if (match) return { apiKey: match.apiKey, label: match.name };
  return { apiKey: ref, label: ref };
}

// Pure evidence extraction matching src/flagsmith/normalizers.ts without importing adapter (ADP-7)
async function fetchFreshEvidenceHash(
  plan: GraduationPlan,
  flagsmith: FlagsmithClient,
  repo: RepoGateway,
): Promise<string> {
  const projectId = plan.instance.projectId;
  const rawEnvs = flagsmith.listProjectEnvironments
    ? await flagsmith.listProjectEnvironments(projectId).catch(() => [])
    : [];
  const catalog = parseEnvCatalog(rawEnvs);

  const primaryResolved = resolveEnvApiKeyAndLabel(
    plan.instance.environmentId || plan.environment,
    catalog,
  );
  const envKey = primaryResolved.apiKey;
  const checkRefs =
    plan.environmentsChecked && plan.environmentsChecked.length > 0
      ? plan.environmentsChecked
      : [plan.environment];
  const resolvedChecks = checkRefs.map((ref) => resolveEnvApiKeyAndLabel(ref, catalog));

  const [rawExp, rawRes, rawTags] = await Promise.all([
    flagsmith.getExperiment(envKey, plan.experimentId),
    flagsmith.getExperimentResults(envKey, plan.experimentId),
    flagsmith.listProjectTags(projectId),
  ]);

  const expRec = asRec(rawExp);
  const cliFeat = await flagsmith.getFeature(plan.flag);
  const cliFeatId =
    typeof asRec(cliFeat)?.id === "number" ? (asRec(cliFeat)!.id as number) : 0;
  const rawProjFeat =
    cliFeatId > 0
      ? await flagsmith.getProjectFeature(projectId, cliFeatId)
      : cliFeat;
  const resolvedFeatId =
    typeof asRec(rawProjFeat)?.id === "number"
      ? (asRec(rawProjFeat)!.id as number)
      : cliFeatId;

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
    resolvedChecks.map(async (c) => ({
      label: c.label,
      raw: await flagsmith.getFlagInEnvironment(plan.flag, c.apiKey),
    })),
  );

  // Normalize flag & variations
  const pf = asRec(rawProjFeat);
  const tagContainer = asRec(rawTags);
  const tagItemsRaw = Array.isArray(tagContainer?.results)
    ? (tagContainer!.results as unknown[])
    : Array.isArray(rawTags)
      ? rawTags
      : null;
  const tagMap = new Map<number, TagEvidence>();
  let catalogValid = tagItemsRaw !== null;
  if (tagItemsRaw) {
    for (const t of tagItemsRaw) {
      const tr = asRec(t);
      if (tr && typeof tr.id === "number" && typeof tr.label === "string") {
        tagMap.set(tr.id, {
          id: tr.id,
          label: tr.label,
          isPermanent: Boolean(tr.is_permanent),
        });
      } else {
        catalogValid = false;
        break;
      }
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
  const flagVariations: VariationSpec[] = [];
  if (fType === "multivariate") {
    flagVariants.push("control");
    const opts = Array.isArray(pf?.multivariate_options)
      ? (pf!.multivariate_options as unknown[])
      : Array.isArray(pf?.variants)
        ? (pf!.variants as unknown[])
        : [];
    for (const o of opts) {
      const or = asRec(o);
      if (!or) continue;
      const k =
        typeof or.key === "string" && or.key
          ? or.key
          : typeof or.string_value === "string" && or.string_value
            ? or.string_value
            : typeof or.value === "string" && or.value
              ? or.value
              : typeof or.id === "number"
                ? String(or.id)
                : null;
      if (!k) continue;
      let val: string | number | boolean | null = null;
      let valueKnown = false;
      const mvType = typeof or.type === "string" ? or.type.toLowerCase() : "";
      if (mvType === "int" && typeof or.integer_value === "number") {
        val = or.integer_value;
        valueKnown = true;
      } else if (mvType === "bool" && typeof or.boolean_value === "boolean") {
        val = or.boolean_value;
        valueKnown = true;
      } else if (typeof or.string_value === "string" && or.string_value.length > 0) {
        val = or.string_value;
        valueKnown = true;
      } else if (
        typeof or.value === "string" ||
        typeof or.value === "number" ||
        typeof or.value === "boolean"
      ) {
        val = or.value;
        valueKnown = true;
      }
      if (!flagVariants.includes(k)) {
        flagVariants.push(k);
        flagVariations.push({ key: k, value: val, valueKnown });
      }
    }
  } else if (fType === "standard") {
    flagVariants.push("on", "off");
  }

  let flagTags: FlagEvidence["tags"];
  if (!pf) {
    flagTags = { status: "unknown", reason: "missing_feature_metadata" };
  } else if (!Array.isArray(pf.tags)) {
    flagTags = { status: "unknown", reason: "feature_tags_missing" };
  } else if (pf.tags.length === 0) {
    flagTags = { status: "verified", tags: [] };
  } else {
    const needsCat = (pf.tags as unknown[]).some((e) => typeof e === "number");
    if (needsCat && !catalogValid) {
      flagTags = { status: "unknown", reason: "unreadable_tag_catalog" };
    } else {
      const resolvedTags: TagEvidence[] = [];
      let badReason: string | null = null;
      for (const entry of pf.tags as unknown[]) {
        if (typeof entry === "number") {
          const found = tagMap.get(entry);
          if (!found) {
            badReason = `unresolved_tag_id:${entry}`;
            break;
          }
          resolvedTags.push(found);
        } else {
          const tr = asRec(entry);
          if (tr && typeof tr.id === "number" && typeof tr.label === "string") {
            resolvedTags.push({
              id: tr.id,
              label: tr.label,
              isPermanent: Boolean(tr.is_permanent),
            });
          } else {
            badReason = "malformed_feature_tag";
            break;
          }
        }
      }
      flagTags = badReason
        ? { status: "unknown", reason: badReason }
        : { status: "verified", tags: resolvedTags };
    }
  }
  const flag: FlagEvidence = {
    id: resolvedFeatId,
    name: typeof pf?.name === "string" ? pf.name : plan.flag,
    type: fType,
    archived: typeof pf?.is_archived === "boolean" ? pf.is_archived : "unknown",
    tags: flagTags,
    variants: flagVariants,
    ...(flagVariations.length > 0 ? { variations: flagVariations } : {}),
  };

  // Normalize experiment
  const expFeature = asRec(expRec?.feature);
  const expFeatureId = typeof expFeature?.id === "number" ? expFeature.id : undefined;
  const expFeatureName = typeof expFeature?.name === "string" ? expFeature.name : undefined;
  const expOptionKeys = new Map<number, string>();
  if (expFeature && Array.isArray(expFeature.multivariate_options)) {
    for (const o of expFeature.multivariate_options as unknown[]) {
      const or = asRec(o);
      if (!or || typeof or.id !== "number") continue;
      const k =
        typeof or.key === "string" && or.key
          ? or.key
          : typeof or.string_value === "string" && or.string_value
            ? or.string_value
            : String(or.id);
      expOptionKeys.set(or.id, k);
    }
  }
  const rdRaw =
    typeof expRec?.rollout_decision === "string" ? expRec.rollout_decision.toLowerCase() : null;
  const rolloutDecision: ExperimentEvidence["rolloutDecision"] =
    rdRaw === "control" ? "control" : rdRaw === "variant" ? "variant" : null;
  const rolloutVariantId =
    typeof expRec?.rollout_variant === "number" ? expRec.rollout_variant : null;
  const rolloutKey =
    rolloutDecision === "control"
      ? "control"
      : rolloutVariantId !== null
        ? (expOptionKeys.get(rolloutVariantId) ?? String(rolloutVariantId))
        : null;

  const resObj = asRec(asRec(rawRes)?.results) ?? asRec(rawRes);
  const payload = asRec(resObj?.payload);
  const srmRaw = payload?.srm_p_value;
  const srm: ExperimentEvidence["srm"] =
    typeof srmRaw === "number" ? (srmRaw < 0.001 ? "fail" : "pass") : "unknown";

  let sample: ExperimentEvidence["sample"] = "unknown";
  const metrics = Array.isArray(payload?.metrics) ? (payload!.metrics as unknown[]) : null;
  if (metrics && metrics.length > 0) {
    const expMetricAgg = new Map<number, string>();
    if (Array.isArray(expRec?.metrics)) {
      for (const em of expRec!.metrics as unknown[]) {
        const emr = asRec(em);
        if (emr && typeof emr.metric === "number" && typeof emr.aggregation === "string") {
          expMetricAgg.set(emr.metric, emr.aggregation.toLowerCase());
        }
      }
    }
    const winnerVar = plan.winner.kind === "variant" ? plan.winner.key : undefined;
    let anyUnknown = false;
    let anyInsufficient = false;
    for (const m of metrics) {
      const mr = asRec(m);
      if (!mr) {
        anyUnknown = true;
        continue;
      }
      const vs = asRec(mr.variants);
      const inf = asRec(mr.inference);
      if (!vs) {
        anyUnknown = true;
        continue;
      }
      if (flagVariants.length >= 2) {
        for (const dv of flagVariants) {
          if (!asRec(vs[dv])) anyUnknown = true;
        }
      }
      const vsEntries = Object.entries(vs);
      if (vsEntries.length < 2) {
        anyUnknown = true;
        continue;
      }
      const agg = typeof mr.metric_id === "number" ? expMetricAgg.get(mr.metric_id) : undefined;
      const isOcc =
        agg === "occurrence" ||
        (agg === undefined && asRec(mr.conversions_timeseries) !== null);
      for (const [vk, rawSt] of vsEntries) {
        const st = asRec(rawSt);
        if (!st || typeof st.n !== "number" || !Number.isFinite(st.n)) {
          anyUnknown = true;
          continue;
        }
        if (st.n < 50) anyInsufficient = true;
        if (isOcc) {
          let conv: number | null =
            typeof st.sum === "number" && Number.isFinite(st.sum) ? st.sum : null;
          if (conv === null) {
            const cts = asRec(mr.conversions_timeseries);
            const pts = cts && Array.isArray(cts.points) ? (cts.points as unknown[]) : null;
            if (pts) {
              let sumPts = 0;
              let saw = false;
              for (const pt of pts) {
                const ci = asRec(asRec(pt)?.converted_identities);
                if (ci && typeof ci[vk] === "number" && Number.isFinite(ci[vk])) {
                  sumPts += ci[vk] as number;
                  saw = true;
                }
              }
              if (saw) conv = sumPts;
            }
          }
          if (conv === null) anyUnknown = true;
          else if (conv < 5) anyInsufficient = true;
        }
      }
      if (!inf) {
        anyUnknown = true;
        continue;
      }
      const infEntries = Object.entries(inf);
      if (infEntries.length === 0) {
        anyInsufficient = true;
      } else if (winnerVar && winnerVar !== "control") {
        if (!(winnerVar in inf)) anyUnknown = true;
        else if (inf[winnerVar] === null) anyInsufficient = true;
        else if (!asRec(inf[winnerVar])) anyUnknown = true;
      } else if (infEntries.every(([, v]) => v === null)) {
        anyInsufficient = true;
      } else if (!infEntries.some(([, v]) => asRec(v) !== null)) {
        anyUnknown = true;
      }
    }
    sample = anyUnknown ? "unknown" : anyInsufficient ? "insufficient" : "sufficient";
  }

  const expStatusRaw = typeof expRec?.status === "string" ? expRec.status.toLowerCase() : "";
  const experiment: ExperimentEvidence = {
    id: String(expRec?.id ?? plan.experimentId),
    ...(expFeatureId !== undefined ? { featureId: expFeatureId } : {}),
    ...(expFeatureName !== undefined ? { featureName: expFeatureName } : {}),
    status:
      expStatusRaw === "completed"
        ? "completed"
        : expStatusRaw === "running" || expStatusRaw === "created" || expStatusRaw === "paused"
          ? "running"
          : "unknown",
    variants: flagVariants,
    ...(flagVariants.includes("control") ? { controlVariant: "control" } : {}),
    ...(rolloutDecision !== null ? { rolloutDecision } : {}),
    ...(rolloutVariantId !== null ? { rolloutVariantId } : {}),
    ...(rolloutKey !== null ? { rolloutKey } : {}),
    resultsAvailable: Boolean(payload),
    srm,
    srmPValue: typeof srmRaw === "number" ? srmRaw : null,
    sample,
    asOf: typeof resObj?.as_of === "string" ? resObj.as_of : null,
    isFinal: typeof resObj?.is_final === "boolean" ? resObj.is_final : "unknown",
  };

  // Normalize environments
  const environments: EnvironmentEvidence[] = rawFlags.map(({ label, raw }) => {
    const fr = asRec(raw);
    if (!fr) {
      return {
        key: label,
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
      key: label,
      enabled,
      served,
      segmentOverrides:
        typeof fr.segment_overrides === "number"
          ? fr.segment_overrides > 0
            ? "present"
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

  let snapshot: SrmSnapshot | null = null;
  try {
    const rawSnap = await repo.readFile(`.flaggrad/evidence/${plan.experimentId}.json`);
    snapshot = JSON.parse(rawSnap) as SrmSnapshot;
  } catch {
    snapshot = null;
  }

  return computeEvidenceHash({
    instance: plan.instance,
    flag,
    experiment,
    snapshot,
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

export interface VerifyCallbackResult {
  passed: boolean;
  exitCode: number | null;
  outputTail: string[];
}

export interface ApplyPlanOptions {
  plan: GraduationPlan;
  approveToken?: string;
  repo: RepoGateway;
  flagsmith: FlagsmithClient;
  now?: () => Date;
  ignoreDirtyPaths?: string[];
  recomputeEvidenceHash?: () => Promise<string>;
  runVerify?: () => Promise<VerifyCallbackResult>;
}

export interface ApplyPlanResult {
  ok: boolean;
  errorCode?: string;
  message?: string;
  writtenFiles?: string[];
  verifyResult?: VerifyCallbackResult;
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

  // 3. Plan expiry check (PLN-11)
  const clock = options.now ?? (() => new Date());
  const expiresMs = Date.parse(plan.expiresAt);
  if (!Number.isFinite(expiresMs) || clock().getTime() > expiresMs) {
    return {
      ok: false,
      errorCode: "PLAN_EXPIRED",
      message: `Graduation plan expired at ${plan.expiresAt}; regenerate the plan.`,
    };
  }

  // 4. Decision readiness check (PLN-7)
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

  // 5. Flagsmith drift check (PLN-4)
  const freshHash = options.recomputeEvidenceHash
    ? await options.recomputeEvidenceHash()
    : await fetchFreshEvidenceHash(plan, flagsmith, repo);
  if (freshHash !== plan.evidenceHash) {
    return {
      ok: false,
      errorCode: "FLAGSMITH_DRIFT",
      message:
        "Flagsmith evidence or target instance/project changed since this plan was created.",
    };
  }

  // 6. Git repository state checks (PLN-5)
  if (await repo.isDirty(options.ignoreDirtyPaths)) {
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

  const originals: Array<{ path: string; content: string }> = [];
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
      originals.push({ path: entry.path, content: current });
    } catch {
      return {
        ok: false,
        errorCode: "FILE_CHANGED",
        message: `File ${entry.path} is missing or unreadable.`,
      };
    }
  }

  // 7. Atomic multi-file write with rollback (PLN-9)
  await repo.writeFilesAtomic(
    plan.files.map((f) => ({ path: f.path, content: f.after })),
  );

  // 8. Optional verification command with automatic restore on failure (VER-1)
  if (options.runVerify) {
    const verifyResult = await options.runVerify();
    if (!verifyResult.passed) {
      await repo.writeFilesAtomic(originals);
      return {
        ok: false,
        errorCode: "VERIFY_FAILED",
        message: `Verification failed (exit ${verifyResult.exitCode ?? 1}); restored ${originals.length} file(s).`,
        verifyResult,
      };
    }
    return {
      ok: true,
      writtenFiles: plan.files.map((f) => f.path),
      verifyResult,
    };
  }

  return {
    ok: true,
    writtenFiles: plan.files.map((f) => f.path),
  };
}
