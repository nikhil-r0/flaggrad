import type { ReadinessInput } from "../../src/types.js";

export function makeReadyInput(
  overrides: Partial<ReadinessInput> = {},
): ReadinessInput {
  const base: ReadinessInput = {
    instance: {
      apiUrl: "http://localhost:8000",
      organisationId: "1",
      projectId: "1",
      environmentId: "2",
    },
    flag: {
      id: 3,
      name: "checkout_v3",
      type: "multivariate",
      archived: false,
      tags: { status: "verified", tags: [] },
      variants: ["control", "B"],
      variations: [{ key: "B", value: "B", valueKnown: true }],
      controlValue: "control",
    },
    experiment: {
      id: "3",
      featureId: 3,
      featureName: "checkout_v3",
      status: "completed",
      variants: ["control", "B"],
      controlVariant: "control",
      rolloutDecision: "variant",
      rolloutVariantId: 2,
      rolloutKey: "B",
      resultsAvailable: true,
      srm: "pass",
      srmPValue: 0.72,
      exposures: { control: 100, B: 100 },
      sample: "sufficient",
      asOf: "2026-11-28T09:30:35.789387Z",
      isFinal: true,
      fetchedAt: "2026-11-28T09:31:37.000Z",
    },
    winner: { kind: "variant", key: "B", value: "B" },
    environments: [
      {
        key: "Production",
        id: "2",
        name: "Production",
        enabled: true,
        served: { kind: "variant", value: "B" },
        segmentOverrides: "none",
        identityOverrides: { status: "enumerated", count: 0 },
      },
      {
        key: "Development",
        id: "1",
        name: "Development",
        enabled: true,
        served: { kind: "variant", value: "B" },
        segmentOverrides: "none",
        identityOverrides: { status: "enumerated", count: 0 },
      },
    ],
    dependencies: { status: "none" },
    health: "not_checked",
    code: {
      ref: "main",
      commit: "abc123def456",
      dirty: false,
      supportedCount: 2,
      uncertainRefs: [],
      repoDynamicFindings: [],
      testRefsCount: 1,
      applicableCodemodCount: 2,
    },
    acknowledged: [],
  };

  return {
    ...base,
    ...overrides,
    instance: { ...base.instance, ...(overrides.instance ?? {}) },
    flag: { ...base.flag, ...(overrides.flag ?? {}) },
    experiment: { ...base.experiment, ...(overrides.experiment ?? {}) },
    code: { ...base.code, ...(overrides.code ?? {}) },
  };
}

export function deepFreeze<T>(obj: T): T {
  if (obj && typeof obj === "object" && !Object.isFrozen(obj)) {
    Object.freeze(obj);
    for (const val of Object.values(obj as Record<string, unknown>)) {
      deepFreeze(val);
    }
  }
  return obj;
}
