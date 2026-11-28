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
} from "../types.js";

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === "object" && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

export function normalizeTags(rawTags: unknown): TagEvidence[] {
  const rec = asRecord(rawTags);
  const items = Array.isArray(rawTags)
    ? rawTags
    : rec && Array.isArray(rec.results)
      ? rec.results
      : [];

  const out: TagEvidence[] = [];
  for (const item of items) {
    const t = asRecord(item);
    if (!t || typeof t.id !== "number" || typeof t.label !== "string") continue;
    out.push({
      id: t.id,
      label: t.label,
      isPermanent: Boolean(t.is_permanent),
    });
  }
  return out;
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
      tags: [],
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

  const tagCatalog = normalizeTags(rawTags);
  const tagById = new Map(tagCatalog.map((t) => [t.id, t]));
  const rawTagList = Array.isArray(f.tags) ? f.tags : [];
  const tags: TagEvidence[] = [];

  for (const entry of rawTagList) {
    if (typeof entry === "number") {
      const found = tagById.get(entry);
      if (found) tags.push(found);
      else tags.push({ id: entry, label: String(entry), isPermanent: false });
    } else {
      const obj = asRecord(entry);
      if (obj && typeof obj.id === "number" && typeof obj.label === "string") {
        tags.push({
          id: obj.id,
          label: obj.label,
          isPermanent: Boolean(obj.is_permanent),
        });
      }
    }
  }

  const variants: string[] = [];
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
      if (key && !variants.includes(key)) variants.push(key);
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
    tags,
    variants,
    ...(controlValue !== undefined ? { controlValue } : {}),
  };
}

export function normalizeExperiment(
  rawExperiment: unknown,
  rawResults: unknown,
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
  const variants: string[] = [];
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
        if (key && !variants.includes(key)) variants.push(key);
      }
    } else if (fType === "STANDARD") {
      variants.push("on", "off");
    }
  }

  const resWrapper = asRecord(rawResults);
  const resObj = resWrapper
    ? asRecord(resWrapper.results) ?? (resWrapper.payload ? resWrapper : null)
    : null;
  const payload = resObj ? asRecord(resObj.payload) : null;

  if (!resObj || !payload) {
    return {
      id: typeof exp.id === "number" || typeof exp.id === "string" ? String(exp.id) : "",
      status,
      variants,
      ...(variants.includes("control") ? { controlVariant: "control" } : {}),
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

  // Evaluate sample sufficiency from Flagsmith metrics payload (n >= 50 per variant & non-null inference)
  let sample: SampleStatus = "unknown";
  const metrics = Array.isArray(payload.metrics) ? payload.metrics : null;
  if (metrics && metrics.length > 0) {
    let anyInsufficient = false;
    let anyInvalid = false;
    for (const m of metrics) {
      const mRec = asRecord(m);
      const variantStats = mRec ? asRecord(mRec.variants) : null;
      const inference = mRec ? asRecord(mRec.inference) : null;
      if (!variantStats) {
        anyInvalid = true;
        continue;
      }
      const statEntries = Object.values(variantStats)
        .map(asRecord)
        .filter((v): v is Record<string, unknown> => v !== null);
      if (statEntries.length < 2) {
        anyInsufficient = true;
        continue;
      }
      for (const st of statEntries) {
        if (typeof st.n !== "number" || st.n < 50) {
          anyInsufficient = true;
        }
      }
      if (inference) {
        const infValues = Object.values(inference);
        if (infValues.length === 0 || infValues.every((v) => v === null)) {
          anyInsufficient = true;
        }
      }
    }
    sample = anyInvalid ? "unknown" : anyInsufficient ? "insufficient" : "sufficient";
  }

  return {
    id: typeof exp.id === "number" || typeof exp.id === "string" ? String(exp.id) : "",
    status,
    variants,
    ...(variants.includes("control") ? { controlVariant: "control" } : {}),
    resultsAvailable: true,
    srm,
    ...(srmPValue !== undefined ? { srmPValue } : {}),
    sample,
    asOf: typeof resObj.as_of === "string" ? resObj.as_of : null,
    isFinal: typeof resObj.is_final === "boolean" ? resObj.is_final : false,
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
        ? "conflict"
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
