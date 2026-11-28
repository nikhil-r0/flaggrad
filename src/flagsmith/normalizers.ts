import type {
  DependenciesEvidence,
  EnvironmentEvidence,
  ExperimentEvidence,
  FlagEvidence,
  HealthEvidence,
  TagEvidence,
} from "../types.js";

export function normalizeFlag(
  _rawProjectFeature: unknown,
  _rawTags: unknown,
): FlagEvidence {
  throw new Error("Not implemented: normalizeFlag");
}

export function normalizeTags(_rawTags: unknown): TagEvidence[] {
  throw new Error("Not implemented: normalizeTags");
}

export function normalizeExperiment(
  _rawExperiment: unknown,
  _rawResults: unknown,
): ExperimentEvidence {
  throw new Error("Not implemented: normalizeExperiment");
}

export function normalizeEnvironmentFlag(
  _envKey: string,
  _rawFlagGet: unknown,
  _envName?: string,
): EnvironmentEvidence {
  throw new Error("Not implemented: normalizeEnvironmentFlag");
}

export function normalizeDependencies(_rawDependents: unknown): DependenciesEvidence {
  throw new Error("Not implemented: normalizeDependencies");
}

export function normalizeHealth(_rawHealthEvents: unknown, _featureId: number): HealthEvidence {
  throw new Error("Not implemented: normalizeHealth");
}
