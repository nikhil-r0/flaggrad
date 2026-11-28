import type { ExperimentEvidence, FlagEvidence, Winner } from "./types.js";

export type WinnerResolutionResult =
  | { status: "resolved"; winner: Winner }
  | {
      status: "error";
      reasonCode: "WINNER_MISSING" | "WINNER_INVALID" | "WINNER_VALUE_UNKNOWN";
      detail?: string;
    };

/**
 * Resolves a CLI `--winner` argument into a strongly-typed `Winner` carrying both
 * variation `key` and served `value`, supporting `on`, `off`, `control`, `rollout`,
 * or an explicit variation key.
 */
export function resolveWinner(
  rawWinner: string | undefined | null,
  flag: FlagEvidence,
  experiment: ExperimentEvidence,
): WinnerResolutionResult {
  const raw = rawWinner?.trim();
  if (!raw) {
    return { status: "error", reasonCode: "WINNER_MISSING" };
  }

  let effectiveRaw = raw;
  const lower = raw.toLowerCase();

  if (lower === "rollout") {
    if (experiment.rolloutDecision === "control") {
      effectiveRaw = "control";
    } else if (experiment.rolloutDecision === "variant" && experiment.rolloutKey) {
      effectiveRaw = experiment.rolloutKey;
    } else {
      return {
        status: "error",
        reasonCode: "WINNER_MISSING",
        detail: "Experiment has no recorded rollout decision/variant",
      };
    }
  }

  const effLower = effectiveRaw.toLowerCase();

  if (effLower === "on" || effLower === "off") {
    if (flag.type === "multivariate") {
      return {
        status: "error",
        reasonCode: "WINNER_INVALID",
        detail: `Boolean winner ${effectiveRaw} cannot be used on multivariate flag ${flag.name}`,
      };
    }
    return {
      status: "resolved",
      winner: { kind: "boolean", enabled: effLower === "on" },
    };
  }

  if (flag.type === "standard") {
    return {
      status: "error",
      reasonCode: "WINNER_INVALID",
      detail: `Variant winner ${effectiveRaw} cannot be used on boolean flag ${flag.name}`,
    };
  }

  const controlKey = experiment.controlVariant ?? "control";
  if (effLower === "control" || effectiveRaw === controlKey) {
    if (flag.controlValue === undefined || flag.controlValue === null) {
      return {
        status: "error",
        reasonCode: "WINNER_VALUE_UNKNOWN",
        detail: `Control variation ${controlKey} has no known served value`,
      };
    }
    return {
      status: "resolved",
      winner: { kind: "variant", key: controlKey, value: flag.controlValue },
    };
  }

  const knownVariations = flag.variations ?? [];
  const matchedSpec = knownVariations.find((v) => v.key === effectiveRaw);
  if (matchedSpec) {
    if (!matchedSpec.valueKnown || matchedSpec.value === undefined || matchedSpec.value === null) {
      return {
        status: "error",
        reasonCode: "WINNER_VALUE_UNKNOWN",
        detail: `Variation key ${effectiveRaw} has no determinable served value`,
      };
    }
    return {
      status: "resolved",
      winner: {
        kind: "variant",
        key: matchedSpec.key,
        value: matchedSpec.value,
      },
    };
  }

  const knownKeys =
    experiment.variants.length > 0 ? experiment.variants : flag.variants;
  if (knownKeys.length > 0 && !knownKeys.includes(effectiveRaw)) {
    return {
      status: "error",
      reasonCode: "WINNER_INVALID",
      detail: `Unknown variation key ${effectiveRaw}`,
    };
  }

  if (flag.type === "unknown" && knownKeys.length === 0) {
    return { status: "error", reasonCode: "WINNER_INVALID" };
  }

  return {
    status: "error",
    reasonCode: "WINNER_VALUE_UNKNOWN",
    detail: `Variation key ${effectiveRaw} has no determinable served value`,
  };
}

/**
 * Returns the set of all known served variation values on `flag` so the scanner
 * can reject `variant_ternary` literals that match no real variation value (`WIN-4`).
 */
export function getKnownVariationValues(
  flag: FlagEvidence,
): Array<string | number | boolean> | undefined {
  if (flag.type !== "multivariate") return undefined;
  const vals: Array<string | number | boolean> = [];
  if (flag.controlValue !== undefined && flag.controlValue !== null) {
    vals.push(flag.controlValue);
  }
  for (const v of flag.variations ?? []) {
    if (v.valueKnown && v.value !== undefined && v.value !== null) {
      if (!vals.includes(v.value)) vals.push(v.value);
    }
  }
  return vals.length > 0 ? vals : undefined;
}
