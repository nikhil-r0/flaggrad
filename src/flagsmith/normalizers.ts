import type {
  DependenciesEvidence,
  EnvironmentEvidence,
  ExperimentEvidence,
  ExperimentStatusEvidence,
  FlagEvidence,
  HealthEvidence,
  SampleStatus,
  ServedState,
  SrmStatus,
  TagEvidence,
  TagEvidenceResult,
  VariationSpec,
  Winner,
} from "../types.js";

/**
 * Sample sufficiency thresholds cited from Flagsmith experimentation docs
 * and pinned against tests/fixtures/captured/experiment-results.json (n >= 50, conversions >= 5).
 */
export const SAMPLE_SUFFICIENCY_THRESHOLDS = {
  MIN_IDENTITIES_PER_VARIANT: 50,
  MIN_OCCURRENCE_CONVERSIONS: 5,
} as const;

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === "object" && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

export function normalizeTags(rawTags: unknown): TagEvidenceResult {
  const rec = asRecord(rawTags);
  const items = Array.isArray(rawTags)
    ? rawTags
    : rec && Array.isArray(rec.results)
      ? rec.results
      : null;

  if (!items) {
    return { status: "unknown", reason: "unreadable_tag_catalog" };
  }

  const out: TagEvidence[] = [];
  for (const item of items) {
    const t = asRecord(item);
    if (!t || typeof t.id !== "number" || typeof t.label !== "string") {
      return { status: "unknown", reason: "malformed_tag_entry" };
    }
    out.push({
      id: t.id,
      label: t.label,
      isPermanent: Boolean(t.is_permanent),
    });
  }
  return { status: "verified", tags: out };
}

export function normalizeFlag(
  rawProjectFeature: unknown,
  rawTags: unknown,
): FlagEvidence {
  const f = asRecord(rawProjectFeature);
  if (!f) {
    return {
      id: 0,
      name: "",
      type: "unknown",
      archived: "unknown",
      tags: { status: "unknown", reason: "missing_feature_metadata" },
      variants: [],
    };
  }

  const rawType = typeof f.type === "string" ? f.type.toUpperCase() : "";
  const type: FlagEvidence["type"] =
    rawType === "MULTIVARIATE"
      ? "multivariate"
      : rawType === "STANDARD"
        ? "standard"
        : "unknown";

  const archived: boolean | "unknown" =
    typeof f.is_archived === "boolean" ? f.is_archived : "unknown";

  let tagsResult: TagEvidenceResult;
  if (!Array.isArray(f.tags)) {
    tagsResult = { status: "unknown", reason: "feature_tags_missing" };
  } else if (f.tags.length === 0) {
    tagsResult = { status: "verified", tags: [] };
  } else {
    const needsCatalog = f.tags.some((e) => typeof e === "number");
    const catalog = needsCatalog
      ? normalizeTags(rawTags)
      : ({ status: "verified", tags: [] } as const);
    if (catalog.status === "unknown") {
      tagsResult = catalog;
    } else {
      const tagById = new Map(catalog.tags.map((t) => [t.id, t]));
      const resolvedTags: TagEvidence[] = [];
      let failureReason: string | null = null;
      for (const entry of f.tags) {
        if (typeof entry === "number") {
          const found = tagById.get(entry);
          if (!found) {
            failureReason = `unresolved_tag_id:${entry}`;
            break;
          }
          resolvedTags.push(found);
        } else {
          const obj = asRecord(entry);
          if (obj && typeof obj.id === "number" && typeof obj.label === "string") {
            resolvedTags.push({
              id: obj.id,
              label: obj.label,
              isPermanent: Boolean(obj.is_permanent),
            });
          } else {
            failureReason = "malformed_feature_tag";
            break;
          }
        }
      }
      tagsResult = failureReason
        ? { status: "unknown", reason: failureReason }
        : { status: "verified", tags: resolvedTags };
    }
  }

  const variants: string[] = [];
  const variations: VariationSpec[] = [];
  if (type === "multivariate") {
    variants.push("control");
    const opts = Array.isArray(f.multivariate_options)
      ? f.multivariate_options
      : Array.isArray(f.variants)
        ? f.variants
        : [];
    for (const opt of opts) {
      const o = asRecord(opt);
      if (!o) continue;
      const key =
        typeof o.key === "string" && o.key.length > 0
          ? o.key
          : typeof o.string_value === "string" && o.string_value.length > 0
            ? o.string_value
            : typeof o.value === "string" && o.value.length > 0
              ? o.value
              : typeof o.id === "number"
                ? String(o.id)
                : null;
      if (!key) continue;

      let servedValue: string | number | boolean | null = null;
      let valueKnown = false;
      const mvType = typeof o.type === "string" ? o.type.toLowerCase() : "";
      if (mvType === "int" && typeof o.integer_value === "number") {
        servedValue = o.integer_value;
        valueKnown = true;
      } else if (mvType === "bool" && typeof o.boolean_value === "boolean") {
        servedValue = o.boolean_value;
        valueKnown = true;
      } else if (typeof o.string_value === "string" && o.string_value.length > 0) {
        servedValue = o.string_value;
        valueKnown = true;
      } else if (
        typeof o.value === "string" ||
        typeof o.value === "number" ||
        typeof o.value === "boolean"
      ) {
        servedValue = o.value;
        valueKnown = true;
      }

      if (!variants.includes(key)) {
        variants.push(key);
        variations.push({ key, value: servedValue, valueKnown });
      }
    }
  } else if (type === "standard") {
    variants.push("on", "off");
  }

  const controlValue =
    typeof f.initial_value === "string" ||
    typeof f.initial_value === "number" ||
    typeof f.initial_value === "boolean" ||
    f.initial_value === null
      ? f.initial_value
      : typeof f.default_value === "string" ||
          typeof f.default_value === "number" ||
          typeof f.default_value === "boolean" ||
          f.default_value === null
        ? f.default_value
        : undefined;

  return {
    id: typeof f.id === "number" ? f.id : 0,
    name: typeof f.name === "string" ? f.name : "",
    type,
    archived,
    tags: tagsResult,
    variants,
    ...(variations.length > 0 ? { variations } : {}),
    ...(controlValue !== undefined ? { controlValue } : {}),
  };
}

function getOccurrenceConversions(
  mRec: Record<string, unknown>,
  variantKey: string,
  statRec: Record<string, unknown>,
): number | null {
  if (typeof statRec.sum === "number" && Number.isFinite(statRec.sum)) {
    return statRec.sum;
  }
  const convTs = asRecord(mRec.conversions_timeseries);
  const points = convTs && Array.isArray(convTs.points) ? convTs.points : null;
  if (!points) return null;
  let total = 0;
  let sawNumeric = false;
  for (const pt of points) {
    const ptRec = asRecord(pt);
    const converted = ptRec ? asRecord(ptRec.converted_identities) : null;
    if (converted && typeof converted[variantKey] === "number" && Number.isFinite(converted[variantKey])) {
      total += converted[variantKey] as number;
      sawNumeric = true;
    }
  }
  return sawNumeric ? total : null;
}

export function evaluateSampleSufficiency(
  expRec: Record<string, unknown> | null,
  payload: Record<string, unknown>,
  declaredVariants: string[],
  selectedWinner?: Winner | string | null,
): SampleStatus {
  const metrics = Array.isArray(payload.metrics) ? payload.metrics : null;
  if (!metrics || metrics.length === 0) return "unknown";

  const winnerVariant =
    typeof selectedWinner === "string"
      ? selectedWinner
      : selectedWinner && typeof selectedWinner === "object" && selectedWinner.kind === "variant"
        ? selectedWinner.key
        : undefined;
  const controlKey = declaredVariants.includes("control") ? "control" : "control";

  const expMetricAgg = new Map<number, string>();
  if (expRec && Array.isArray(expRec.metrics)) {
    for (const em of expRec.metrics) {
      const emRec = asRecord(em);
      if (emRec && typeof emRec.metric === "number" && typeof emRec.aggregation === "string") {
        expMetricAgg.set(emRec.metric, emRec.aggregation.toLowerCase());
      }
    }
  }

  let anyUnknown = false;
  let anyInsufficient = false;

  for (const m of metrics) {
    const mRec = asRecord(m);
    if (!mRec) {
      anyUnknown = true;
      continue;
    }
    const variantStats = asRecord(mRec.variants);
    const inference = asRecord(mRec.inference);
    if (!variantStats) {
      anyUnknown = true;
      continue;
    }

    if (declaredVariants.length >= 2) {
      for (const dv of declaredVariants) {
        if (!asRecord(variantStats[dv])) {
          anyUnknown = true;
        }
      }
    }

    const statEntries = Object.entries(variantStats);
    if (statEntries.length < 2) {
      anyUnknown = true;
      continue;
    }

    const metricAgg =
      typeof mRec.metric_id === "number" ? expMetricAgg.get(mRec.metric_id) : undefined;
    const isOccurrence =
      metricAgg === "occurrence" ||
      (metricAgg === undefined && asRecord(mRec.conversions_timeseries) !== null);

    for (const [vKey, rawSt] of statEntries) {
      const st = asRecord(rawSt);
      if (!st || typeof st.n !== "number" || !Number.isFinite(st.n)) {
        anyUnknown = true;
        continue;
      }
      if (st.n < SAMPLE_SUFFICIENCY_THRESHOLDS.MIN_IDENTITIES_PER_VARIANT) {
        anyInsufficient = true;
      }
      if (isOccurrence) {
        const conversions = getOccurrenceConversions(mRec, vKey, st);
        if (conversions === null) {
          anyUnknown = true;
        } else if (conversions < SAMPLE_SUFFICIENCY_THRESHOLDS.MIN_OCCURRENCE_CONVERSIONS) {
          anyInsufficient = true;
        }
      }
    }

    if (!inference) {
      anyUnknown = true;
      continue;
    }

    const infEntries = Object.entries(inference);
    if (infEntries.length === 0) {
      anyInsufficient = true;
      continue;
    }

    if (winnerVariant && winnerVariant !== controlKey) {
      if (!(winnerVariant in inference)) {
        anyUnknown = true;
      } else if (inference[winnerVariant] === null) {
        anyInsufficient = true;
      } else if (!asRecord(inference[winnerVariant])) {
        anyUnknown = true;
      }
    } else if (infEntries.every(([, v]) => v === null)) {
      anyInsufficient = true;
    } else if (!infEntries.some(([, v]) => asRecord(v) !== null)) {
      anyUnknown = true;
    }
  }

  return anyUnknown ? "unknown" : anyInsufficient ? "insufficient" : "sufficient";
}

export function normalizeExperiment(
  rawExperiment: unknown,
  rawResults: unknown,
  selectedWinner?: Winner | string | null,
): ExperimentEvidence {
  const exp = asRecord(rawExperiment);
  if (!exp) {
    return {
      id: "",
      status: "unknown",
      variants: [],
      resultsAvailable: false,
      srm: "unknown",
      sample: "unknown",
    };
  }

  if (exp.notFound === true) {
    return {
      id: typeof exp.id === "string" || typeof exp.id === "number" ? String(exp.id) : "",
      status: "not_found",
      variants: [],
      resultsAvailable: false,
      srm: "unknown",
      sample: "unknown",
    };
  }

  const rawStatus = typeof exp.status === "string" ? exp.status.toLowerCase() : "";
  const status: ExperimentStatusEvidence =
    rawStatus === "completed"
      ? "completed"
      : rawStatus === "created" || rawStatus === "running" || rawStatus === "paused"
        ? "running"
        : "unknown";

  const feature = asRecord(exp.feature);
  const featureId = typeof feature?.id === "number" ? feature.id : undefined;
  const featureName = typeof feature?.name === "string" ? feature.name : undefined;
  const variants: string[] = [];
  const optionKeyById = new Map<number, string>();
  if (feature) {
    const fType = typeof feature.type === "string" ? feature.type.toUpperCase() : "";
    if (fType === "MULTIVARIATE") {
      variants.push("control");
      const opts = Array.isArray(feature.multivariate_options)
        ? feature.multivariate_options
        : [];
      for (const opt of opts) {
        const o = asRecord(opt);
        if (!o) continue;
        const key =
          typeof o.key === "string" && o.key.length > 0
            ? o.key
            : typeof o.string_value === "string" && o.string_value.length > 0
              ? o.string_value
              : typeof o.id === "number"
                ? String(o.id)
                : null;
        if (key && typeof o.id === "number") optionKeyById.set(o.id, key);
        if (key && !variants.includes(key)) variants.push(key);
      }
    } else if (fType === "STANDARD") {
      variants.push("on", "off");
    }
  }

  const rolloutDecisionRaw =
    typeof exp.rollout_decision === "string" ? exp.rollout_decision.toLowerCase() : null;
  const rolloutDecision: ExperimentEvidence["rolloutDecision"] =
    rolloutDecisionRaw === "control"
      ? "control"
      : rolloutDecisionRaw === "variant"
        ? "variant"
        : null;
  const rolloutVariantId =
    typeof exp.rollout_variant === "number" ? exp.rollout_variant : null;
  const rolloutKey =
    rolloutDecision === "control"
      ? "control"
      : rolloutVariantId !== null
        ? (optionKeyById.get(rolloutVariantId) ?? String(rolloutVariantId))
        : null;

  const resWrapper = asRecord(rawResults);
  const resObj = resWrapper
    ? asRecord(resWrapper.results) ?? (resWrapper.payload ? resWrapper : null)
    : null;
  const payload = resObj ? asRecord(resObj.payload) : null;

  if (!resObj || !payload) {
    return {
      id: typeof exp.id === "number" || typeof exp.id === "string" ? String(exp.id) : "",
      ...(featureId !== undefined ? { featureId } : {}),
      ...(featureName !== undefined ? { featureName } : {}),
      status,
      variants,
      ...(variants.includes("control") ? { controlVariant: "control" } : {}),
      ...(rolloutDecision !== null ? { rolloutDecision } : {}),
      ...(rolloutVariantId !== null ? { rolloutVariantId } : {}),
      ...(rolloutKey !== null ? { rolloutKey } : {}),
      resultsAvailable: false,
      srm: "unknown",
      sample: "unknown",
      fetchedAt: new Date().toISOString(),
    };
  }

  const srmRaw = payload.srm_p_value;
  let srm: SrmStatus = "unknown";
  let srmPValue: number | null | undefined;
  if (typeof srmRaw === "number" && Number.isFinite(srmRaw)) {
    srmPValue = srmRaw;
    srm = srmRaw < 0.001 ? "fail" : "pass";
  } else if (srmRaw === null) {
    srmPValue = null;
    srm = "unknown";
  }

  const sample = evaluateSampleSufficiency(exp, payload, variants, selectedWinner);
  const exposures: Record<string, number> = {};
  const firstMetric = Array.isArray(payload.metrics) ? asRecord(payload.metrics[0]) : null;
  const firstVariants = firstMetric ? asRecord(firstMetric.variants) : null;
  if (firstVariants) {
    for (const [k, v] of Object.entries(firstVariants)) {
      const vr = asRecord(v);
      if (vr && typeof vr.n === "number" && Number.isFinite(vr.n)) {
        exposures[k] = vr.n;
      }
    }
  }

  return {
    id: typeof exp.id === "number" || typeof exp.id === "string" ? String(exp.id) : "",
    ...(featureId !== undefined ? { featureId } : {}),
    ...(featureName !== undefined ? { featureName } : {}),
    status,
    variants,
    ...(variants.includes("control") ? { controlVariant: "control" } : {}),
    ...(rolloutDecision !== null ? { rolloutDecision } : {}),
    ...(rolloutVariantId !== null ? { rolloutVariantId } : {}),
    ...(rolloutKey !== null ? { rolloutKey } : {}),
    resultsAvailable: true,
    srm,
    ...(srmPValue !== undefined ? { srmPValue } : {}),
    ...(Object.keys(exposures).length > 0 ? { exposures } : {}),
    sample,
    asOf: typeof resObj.as_of === "string" ? resObj.as_of : null,
    isFinal: typeof resObj.is_final === "boolean" ? resObj.is_final : "unknown",
    fetchedAt: new Date().toISOString(),
  };
}

export function normalizeEnvironmentFlag(
  envKey: string,
  rawFlagGet: unknown,
  envName?: string,
): EnvironmentEvidence {
  const f = asRecord(rawFlagGet);
  if (!f) {
    return {
      key: envKey,
      ...(envName ? { name: envName } : {}),
      enabled: "unknown",
      served: { kind: "unknown" },
      segmentOverrides: "unknown",
      identityOverrides: { status: "not_enumerated" },
    };
  }

  const enabled: boolean | "unknown" =
    typeof f.enabled === "boolean" ? f.enabled : "unknown";
  const fType = typeof f.type === "string" ? f.type.toLowerCase() : "";

  let served: ServedState = { kind: "unknown" };
  if (enabled === false) {
    // Disabled flag never serves a treatment variant regardless of stale weights
    served = { kind: "boolean", value: false };
  } else if (enabled === true) {
    if (fType === "multivariate") {
      const variants = Array.isArray(f.variants) ? f.variants : [];
      const parsed = variants
        .map(asRecord)
        .filter((v): v is Record<string, unknown> => v !== null)
        .map((v) => ({
          key:
            typeof v.key === "string" && v.key.length > 0
              ? v.key
              : typeof v.value === "string" && v.value.length > 0
                ? v.value
                : typeof v.id === "number"
                  ? String(v.id)
                  : "unknown",
          weight: typeof v.weight === "number" ? v.weight : 0,
        }));

      const totalWeight = parsed.reduce((acc, v) => acc + v.weight, 0);
      const fullWinner = parsed.find((v) => v.weight === 100);
      if (fullWinner) {
        served = { kind: "variant", value: fullWinner.key };
      } else if (totalWeight === 0) {
        served = { kind: "variant", value: "control" };
      } else {
        served = { kind: "split" };
      }
    } else if (fType === "standard") {
      served = { kind: "boolean", value: true };
    }
  }

  const segmentOverrides =
    typeof f.segment_overrides === "number"
      ? f.segment_overrides > 0
        ? "present"
        : "none"
      : "unknown";

  const identityOverrides =
    typeof f.identity_overrides === "number"
      ? ({ status: "enumerated", count: f.identity_overrides } as const)
      : ({ status: "not_enumerated" } as const);

  return {
    key: envKey,
    ...(envName ? { name: envName } : {}),
    enabled,
    served,
    segmentOverrides,
    identityOverrides,
  };
}

export function normalizeDependencies(rawDependents: unknown): DependenciesEvidence {
  const rec = asRecord(rawDependents);
  const items = Array.isArray(rawDependents)
    ? rawDependents
    : rec && Array.isArray(rec.results)
      ? rec.results
      : null;

  if (!items) return { status: "unknown" };
  if (items.length === 0) return { status: "none" };

  const dependents = items.map((d) => {
    const r = asRecord(d);
    const nested = r ? asRecord(r.feature) : null;
    if (nested && typeof nested.name === "string") return nested.name;
    if (r && typeof r.name === "string") return r.name;
    if (r && typeof r.id === "number") return String(r.id);
    return "unknown";
  });

  return { status: "dependents_present", dependents };
}

export function normalizeHealth(
  rawHealthEvents: unknown,
  featureId: number,
): HealthEvidence {
  if (!Array.isArray(rawHealthEvents)) return "not_checked";
  for (const ev of rawHealthEvents) {
    const r = asRecord(ev);
    if (!r) continue;
    if (r.feature === featureId && String(r.type).toUpperCase() === "UNHEALTHY") {
      return "unhealthy";
    }
  }
  return "healthy";
}
