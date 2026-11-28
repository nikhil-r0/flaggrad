import type { ReadinessInput } from "../../src/types.js";

export function makeReadyInput(
  overrides: Partial<ReadinessInput> = {},
): ReadinessInput {
  const base: ReadinessInput = {
    instance: {
      apiUrl: "http://localhost:8000",
      organisationId: "1",
      projectId: "1",
      environmentKey: "Qc5m7bw7NjVmdzsNnNpaF5",
    },
    flag: {
      id: 3,
      name: "checkout_v3",
      type: "multivariate",
      archived: false,
      tags: { status: "verified", tags: [] },
      variants: ["control", "B"],
      controlValue: "control",
    },
    experiment: {
      id: "3",
      featureId: 3,
      featureName: "checkout_v3",
      status: "completed",
      variants: ["control", "B"],
      controlVariant: "control",
      resultsAvailable: true,
      srm: "pass",
      srmPValue: 0.72,
      sample: "sufficient",
      asOf: "2026-11-28T09:30:35.789387Z",
      isFinal: true,
      fetchedAt: "2026-11-28T09:31:37.000Z",
    },
    winner: { kind: "variant", value: "B" },
    environments: [
      {
        key: "production",
        name: "Production",
        enabled: true,
        served: { kind: "variant", value: "B" },
        segmentOverrides: "none",
        identityOverrides: { status: "enumerated", count: 0 },
      },
      {
        key: "development",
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
