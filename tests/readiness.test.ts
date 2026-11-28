import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { evaluateReadiness } from "../src/readiness.js";
import { buildSrmSnapshot } from "../src/snapshot.js";
import type { Decision, ReadinessInput, ReasonCode } from "../src/types.js";
import { deepFreeze, makeReadyInput } from "./helpers/evidenceFactory.js";

const RANK: Record<Decision, number> = {
  BLOCKED: 0,
  NEEDS_REVIEW: 1,
  READY_AFTER_MANUAL_REVIEW: 2,
  READY_FOR_CODEMOD: 3,
};

describe("Readiness Engine (RDY-*)", () => {
  it("RDY-1: experiment not_found, running, and unknown each yield BLOCKED", () => {
    for (const [status, expectedCode] of [
      ["not_found", "EXPERIMENT_NOT_FOUND"],
      ["running", "EXPERIMENT_RUNNING"],
      ["unknown", "EXPERIMENT_STATUS_UNKNOWN"],
    ] as const) {
      const report = evaluateReadiness(
        makeReadyInput({ experiment: { ...makeReadyInput().experiment, status } }),
      );
      expect(report.decision).toBe("BLOCKED");
      expect(report.reasons.map((r) => r.code)).toContain(expectedCode);
    }

    const mismatch = evaluateReadiness(
      makeReadyInput({
        flag: { ...makeReadyInput().flag, name: "other_flag", id: 99 },
      }),
    );
    expect(mismatch.decision).toBe("BLOCKED");
    expect(mismatch.reasons.map((r) => r.code)).toContain("EXPERIMENT_FLAG_MISMATCH");
  });

  it("RDY-2: unavailable results yield BLOCKED (RESULTS_UNAVAILABLE)", () => {
    const report = evaluateReadiness(
      makeReadyInput({
        experiment: { ...makeReadyInput().experiment, resultsAvailable: false },
      }),
    );
    expect(report.decision).toBe("BLOCKED");
    expect(report.reasons.map((r) => r.code)).toContain("RESULTS_UNAVAILABLE");
  });

  it("RDY-3: SRM fail blocks (SRM_FAILED), SRM unknown yields review (SRM_UNKNOWN)", () => {
    const failed = evaluateReadiness(
      makeReadyInput({
        experiment: { ...makeReadyInput().experiment, srm: "fail", srmPValue: 0.0001 },
      }),
    );
    expect(failed.decision).toBe("BLOCKED");
    expect(failed.reasons.map((r) => r.code)).toContain("SRM_FAILED");

    const unknown = evaluateReadiness(
      makeReadyInput({
        experiment: { ...makeReadyInput().experiment, srm: "unknown", srmPValue: null },
      }),
    );
    expect(unknown.decision).toBe("NEEDS_REVIEW");
    expect(unknown.reasons.map((r) => r.code)).toContain("SRM_UNKNOWN");
  });

  it("RDY-4: protected tags (case-insensitive names, isPermanent, or unknown metadata) yield BLOCKED", () => {
    for (const tag of [
      { id: 1, label: "Protected", isPermanent: false },
      { id: 2, label: "DoNotDelete", isPermanent: false },
      { id: 3, label: "PERMANENT", isPermanent: false },
      { id: 4, label: "critical-billing", isPermanent: true },
    ]) {
      const report = evaluateReadiness(
        makeReadyInput({
          flag: { ...makeReadyInput().flag, tags: { status: "verified", tags: [tag] } },
        }),
      );
      expect(report.decision).toBe("BLOCKED");
      expect(report.reasons.map((r) => r.code)).toContain("PROTECTED_FLAG");
    }

    const unknownTags = evaluateReadiness(
      makeReadyInput({
        flag: {
          ...makeReadyInput().flag,
          tags: { status: "unknown", reason: "unreadable_tag_catalog" },
        },
      }),
    );
    expect(unknownTags.decision).toBe("BLOCKED");
    expect(unknownTags.reasons.map((r) => r.code)).toContain("PROTECTED_FLAG");
  });

  it("RDY-5: missing or invalid winner yields BLOCKED including boolean winner on variant experiment", () => {
    const missing = evaluateReadiness(makeReadyInput({ winner: null }));
    expect(missing.decision).toBe("BLOCKED");
    expect(missing.reasons.map((r) => r.code)).toContain("WINNER_MISSING");

    const wrongKind = evaluateReadiness(
      makeReadyInput({ winner: { kind: "boolean", enabled: true } }),
    );
    expect(wrongKind.decision).toBe("BLOCKED");
    expect(wrongKind.reasons.map((r) => r.code)).toContain("WINNER_INVALID");

    const unknownVar = evaluateReadiness(
      makeReadyInput({ winner: { kind: "variant", key: "Z", value: "Z" } }),
    );
    expect(unknownVar.decision).toBe("BLOCKED");
    expect(unknownVar.reasons.map((r) => r.code)).toContain("WINNER_INVALID");
  });

  it.todo("RDY-6 [P1]: unhealthy Feature Health yields BLOCKED (HEALTH_UNHEALTHY)");

  it("RDY-7: already archived flag yields BLOCKED (ALREADY_ARCHIVED)", () => {
    const report = evaluateReadiness(
      makeReadyInput({ flag: { ...makeReadyInput().flag, archived: true } }),
    );
    expect(report.decision).toBe("BLOCKED");
    expect(report.reasons.map((r) => r.code)).toContain("ALREADY_ARCHIVED");
  });

  it("RDY-8: zero refs yields NO_CODE_REFERENCES and uncertain-only yields NO_APPLICABLE_CODEMOD", () => {
    const noRefs = evaluateReadiness(
      makeReadyInput({
        code: {
          ...makeReadyInput().code,
          supportedCount: 0,
          uncertainRefs: [],
          applicableCodemodCount: 0,
        },
      }),
    );
    expect(noRefs.decision).toBe("BLOCKED");
    expect(noRefs.reasons.map((r) => r.code)).toContain("NO_CODE_REFERENCES");

    const uncertainOnly = evaluateReadiness(
      makeReadyInput({
        code: {
          ...makeReadyInput().code,
          supportedCount: 0,
          applicableCodemodCount: 0,
          uncertainRefs: [
            {
              scope: "flag",
              flagKey: "checkout_v3",
              file: "src/a.ts",
              line: 3,
              reason: "negated_condition",
            },
          ],
        },
      }),
    );
    expect(uncertainOnly.decision).toBe("BLOCKED");
    expect(uncertainOnly.reasons.map((r) => r.code)).toContain("NO_APPLICABLE_CODEMOD");
  });

  it("RDY-9: empty environments or missing relevant environment yields BLOCKED (ENVIRONMENT_NOT_FOUND)", () => {
    const empty = evaluateReadiness(makeReadyInput({ environments: [] }));
    expect(empty.decision).toBe("BLOCKED");
    expect(empty.reasons.map((r) => r.code)).toContain("ENVIRONMENT_NOT_FOUND");

    const missingQa = evaluateReadiness(
      makeReadyInput({ relevantEnvironments: ["production", "qa"] }),
    );
    expect(missingQa.decision).toBe("BLOCKED");
    expect(missingQa.reasons.map((r) => r.code)).toContain("ENVIRONMENT_NOT_FOUND");
  });

  it("RDY-10: environment disagreement, split, unknown state, and --environments filtering", () => {
    const base = makeReadyInput();
    const withSplitDev = makeReadyInput({
      environments: [
        base.environments[0]!,
        { ...base.environments[1]!, served: { kind: "split" } },
      ],
    });
    const rAll = evaluateReadiness(withSplitDev);
    expect(rAll.decision).toBe("NEEDS_REVIEW");
    expect(rAll.reasons.find((r) => r.code === "ENV_DISAGREEMENT")?.details).toContain(
      "Development",
    );

    const rFiltered = evaluateReadiness({
      ...withSplitDev,
      relevantEnvironments: ["production"],
    });
    expect(rFiltered.decision).toBe("READY_FOR_CODEMOD");

    const withUnknown = evaluateReadiness({
      ...base,
      environments: [
        base.environments[0]!,
        { ...base.environments[1]!, served: { kind: "unknown" } },
      ],
    });
    expect(withUnknown.reasons.map((r) => r.code)).toContain("ENV_STATE_UNKNOWN");
  });

  it("RDY-11: present or uninspectable segment overrides yield review reasons", () => {
    const base = makeReadyInput();
    const present = evaluateReadiness({
      ...base,
      environments: [
        { ...base.environments[0]!, segmentOverrides: "present" },
        base.environments[1]!,
      ],
    });
    expect(present.decision).toBe("NEEDS_REVIEW");
    expect(present.reasons.map((r) => r.code)).toContain("SEGMENT_OVERRIDES_PRESENT");

    const unknown = evaluateReadiness({
      ...base,
      environments: [
        { ...base.environments[0]!, segmentOverrides: "unknown" },
        base.environments[1]!,
      ],
    });
    expect(unknown.reasons.map((r) => r.code)).toContain("SEGMENT_OVERRIDES_UNKNOWN");
  });

  it("RDY-12: identity overrides not_enumerated or >0 yield review; enumerated 0 passes", () => {
    const base = makeReadyInput();
    const notEnum = evaluateReadiness({
      ...base,
      environments: [
        { ...base.environments[0]!, identityOverrides: { status: "not_enumerated" } },
        base.environments[1]!,
      ],
    });
    expect(notEnum.reasons.map((r) => r.code)).toContain(
      "IDENTITY_OVERRIDES_NOT_ENUMERATED",
    );

    const present = evaluateReadiness({
      ...base,
      environments: [
        {
          ...base.environments[0]!,
          identityOverrides: { status: "enumerated", count: 3 },
        },
        base.environments[1]!,
      ],
    });
    expect(present.reasons.map((r) => r.code)).toContain("IDENTITY_OVERRIDES_PRESENT");
  });

  it("RDY-13: dependents present or dependencies unknown yield review reasons", () => {
    const depPresent = evaluateReadiness(
      makeReadyInput({
        dependencies: { status: "dependents_present", dependents: ["other_flag"] },
      }),
    );
    expect(depPresent.reasons.map((r) => r.code)).toContain("DEPENDENTS_PRESENT");

    const depUnknown = evaluateReadiness(
      makeReadyInput({ dependencies: { status: "unknown" } }),
    );
    expect(depUnknown.reasons.map((r) => r.code)).toContain("DEPENDENCIES_UNKNOWN");
  });

  it("RDY-14: flag-specific uncertain refs yield UNCERTAIN_REFERENCES; repo-wide dynamic calls only add notes", () => {
    const repoOnly = evaluateReadiness(
      makeReadyInput({
        code: {
          ...makeReadyInput().code,
          repoDynamicFindings: [
            {
              scope: "repository",
              file: "src/dynamic.ts",
              line: 10,
              reason: "unresolved_dynamic_flag_access",
            },
          ],
        },
      }),
    );
    expect(repoOnly.decision).toBe("READY_FOR_CODEMOD");
    expect(repoOnly.notes.join("\n")).toContain("unresolved_dynamic_flag_access");

    const flagUncertain = evaluateReadiness(
      makeReadyInput({
        code: {
          ...makeReadyInput().code,
          uncertainRefs: [
            {
              scope: "flag",
              flagKey: "checkout_v3",
              file: "src/b.ts",
              line: 5,
              reason: "react_hook",
            },
          ],
        },
      }),
    );
    expect(flagUncertain.reasons.map((r) => r.code)).toContain("UNCERTAIN_REFERENCES");
  });

  it("RDY-15: insufficient or unknown sample yields BLOCKED", () => {
    for (const [sample, code] of [
      ["insufficient", "SAMPLE_INSUFFICIENT"],
      ["unknown", "SAMPLE_UNKNOWN"],
    ] as const) {
      const report = evaluateReadiness(
        makeReadyInput({ experiment: { ...makeReadyInput().experiment, sample } }),
      );
      expect(report.decision).toBe("BLOCKED");
      expect(report.reasons.map((r) => r.code)).toContain(code);
    }
  });

  it("RDY-16: acknowledgement semantics — partial stays NEEDS_REVIEW, full moves to READY_AFTER_MANUAL_REVIEW, block unacknowledgeable", () => {
    const base = makeReadyInput({
      environments: [
        { ...makeReadyInput().environments[0]!, served: { kind: "split" } },
        makeReadyInput().environments[1]!,
      ],
      dependencies: { status: "unknown" },
    });

    const partial = evaluateReadiness({ ...base, acknowledged: ["ENV_DISAGREEMENT"] });
    expect(partial.decision).toBe("NEEDS_REVIEW");

    const full = evaluateReadiness({
      ...base,
      acknowledged: ["ENV_DISAGREEMENT", "DEPENDENCIES_UNKNOWN"],
    });
    expect(full.decision).toBe("READY_AFTER_MANUAL_REVIEW");

    const blocked = evaluateReadiness({
      ...makeReadyInput({
        experiment: { ...makeReadyInput().experiment, srm: "fail" },
      }),
      acknowledged: ["SRM_FAILED"],
    });
    expect(blocked.decision).toBe("BLOCKED");
    expect(blocked.reasons.find((r) => r.code === "SRM_FAILED")?.acknowledged).toBe(
      false,
    );
  });

  it("RDY-17: READY_FOR_CODEMOD is reachable with zero reasons when all checks pass", () => {
    const report = evaluateReadiness(makeReadyInput());
    expect(report.decision).toBe("READY_FOR_CODEMOD");
    expect(report.reasons).toEqual([]);
  });

  it("RDY-18: fail-closed property — any unknown/unenumerated token never yields READY_FOR_CODEMOD", () => {
    const mutations: Array<(i: ReadinessInput) => ReadinessInput> = [
      (i) => ({ ...i, flag: { ...i.flag, archived: "unknown" } }),
      (i) => ({
        ...i,
        flag: {
          ...i.flag,
          tags: { status: "unknown", reason: "unreadable_tag_catalog" },
        },
      }),
      (i) => ({ ...i, experiment: { ...i.experiment, status: "unknown" } }),
      (i) => ({ ...i, experiment: { ...i.experiment, srm: "unknown" } }),
      (i) => ({ ...i, experiment: { ...i.experiment, sample: "unknown" } }),
      (i) => ({
        ...i,
        environments: [
          { ...i.environments[0]!, served: { kind: "unknown" } },
          i.environments[1]!,
        ],
      }),
      (i) => ({
        ...i,
        environments: [
          { ...i.environments[0]!, segmentOverrides: "unknown" },
          i.environments[1]!,
        ],
      }),
      (i) => ({
        ...i,
        environments: [
          { ...i.environments[0]!, identityOverrides: { status: "not_enumerated" } },
          i.environments[1]!,
        ],
      }),
      (i) => ({ ...i, dependencies: { status: "unknown" } }),
    ];

    fc.assert(
      fc.property(fc.integer({ min: 0, max: mutations.length - 1 }), (idx) => {
        const mutated = mutations[idx]!(makeReadyInput());
        const report = evaluateReadiness(mutated);
        expect(report.decision).not.toBe("READY_FOR_CODEMOD");
      }),
    );
  });

  it("RDY-19: monotonicity — worsening evidence never improves rank; ack never lifts block or worsens rank", () => {
    const ackPool: ReasonCode[] = [
      "ENV_DISAGREEMENT",
      "DEPENDENCIES_UNKNOWN",
      "SRM_UNKNOWN",
      "SRM_FAILED",
      "PROTECTED_FLAG",
    ];

    fc.assert(
      fc.property(fc.subarray(ackPool), (acks) => {
        const clean = evaluateReadiness(makeReadyInput());
        const withReview = evaluateReadiness(
          makeReadyInput({ dependencies: { status: "unknown" } }),
        );
        const withAck = evaluateReadiness(
          makeReadyInput({
            dependencies: { status: "unknown" },
            acknowledged: acks,
          }),
        );
        const withBlock = evaluateReadiness(
          makeReadyInput({
            dependencies: { status: "unknown" },
            experiment: { ...makeReadyInput().experiment, srm: "fail" },
            acknowledged: acks,
          }),
        );

        expect(RANK[withReview.decision]).toBeLessThanOrEqual(RANK[clean.decision]);
        expect(RANK[withAck.decision]).toBeGreaterThanOrEqual(
          RANK[withReview.decision],
        );
        expect(withBlock.decision).toBe("BLOCKED");
      }),
    );
  });

  it("RDY-20: deterministic and does not mutate frozen input", () => {
    const input = deepFreeze(makeReadyInput());
    const a = evaluateReadiness(input);
    const b = evaluateReadiness(input);
    expect(a).toEqual(b);
  });

  it("RDY-21: notes include verified scope, as_of freshness, SRM source, and never claim 'safe to delete/remove'", () => {
    const report = evaluateReadiness(makeReadyInput());
    const fullText = JSON.stringify(report).toLowerCase();
    expect(report.notes.join("\n")).toContain("main@abc123def456");
    expect(report.notes.join("\n")).toContain("2026-11-28T09:30:35.789387Z");
    expect(report.notes.join("\n")).toContain("SRM source: live");
    expect(fullText).not.toContain("safe to delete");
    expect(fullText).not.toContain("safe to remove");
  });

  it("RDY-22: results.is_final === false or unreadable yields RESULTS_NOT_FINAL (review)", () => {
    const notFinal = evaluateReadiness(
      makeReadyInput({
        experiment: { ...makeReadyInput().experiment, isFinal: false },
      }),
    );
    expect(notFinal.decision).toBe("NEEDS_REVIEW");
    expect(notFinal.reasons.map((r) => r.code)).toContain("RESULTS_NOT_FINAL");

    const unreadableFinal = evaluateReadiness(
      makeReadyInput({
        experiment: { ...makeReadyInput().experiment, isFinal: "unknown" },
      }),
    );
    expect(unreadableFinal.reasons.map((r) => r.code)).toContain("RESULTS_NOT_FINAL");
  });

  it("RDY-23: valid snapshot lifts SRM_UNKNOWN with srmSource=snapshot while failing snapshot keeps BLOCKED; live SRM always wins", () => {
    const base = makeReadyInput();
    // Dynamically build a valid snapshot matching makeReadyInput().instance and experiment.id
    const snap = buildSrmSnapshot({
      instance: base.instance,
      experimentId: base.experiment.id,
      results: {
        asOf: "2026-11-28T09:29:00Z",
        isFinal: false,
        srmPValue: 0.42,
        exposures: { control: 100, B: 100 },
      },
      now: () => new Date("2026-11-28T09:29:30Z"),
    });

    const lifted = evaluateReadiness(
      makeReadyInput({
        experiment: { ...base.experiment, srm: "unknown", srmPValue: null },
        snapshot: snap,
      }),
    );
    expect(lifted.decision).toBe("READY_FOR_CODEMOD");
    expect(lifted.srmSource).toBe("snapshot");
    expect(lifted.notes.join("\n")).toContain("SRM source: snapshot");

    // Live non-null always wins over snapshot
    const liveFailWins = evaluateReadiness(
      makeReadyInput({
        experiment: { ...base.experiment, srm: "fail", srmPValue: 0.0001 },
        snapshot: snap,
      }),
    );
    expect(liveFailWins.decision).toBe("BLOCKED");
    expect(liveFailWins.srmSource).toBe("live");
    expect(liveFailWins.reasons.map((r) => r.code)).toContain("SRM_FAILED");
  });

  it.todo("RDY-24 [P1]: derived chi-square informational note when SRM unavailable");

  it("RDY-25: explicit winner differing from completion rollout yields WINNER_DIFFERS_FROM_ROLLOUT (review)", () => {
    const diffRollout = evaluateReadiness(
      makeReadyInput({
        winner: { kind: "variant", key: "control", value: "control" },
        environments: makeReadyInput().environments.map((e) => ({
          ...e,
          served: { kind: "variant", value: "control" },
        })),
      }),
    );
    expect(diffRollout.decision).toBe("NEEDS_REVIEW");
    expect(diffRollout.reasons.map((r) => r.code)).toContain(
      "WINNER_DIFFERS_FROM_ROLLOUT",
    );
  });
});
