import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { applyCodemod } from "../src/codemod.js";
import { evaluateReadiness } from "../src/readiness.js";
import { scanSources } from "../src/scanner.js";
import { buildSrmSnapshot, verifySrmSnapshot } from "../src/snapshot.js";
import { getKnownVariationValues, resolveWinner } from "../src/winner.js";
import { makeReadyInput } from "./helpers/evidenceFactory.js";

describe("Winner Model (WIN-*) & SRM Snapshots (SNP-*)", () => {
  it("WIN-1: resolves variation key to served value when key !== value and codemod uses value", () => {
    const base = makeReadyInput();
    const flag = {
      ...base.flag,
      variants: ["control", "variant_b"],
      variations: [{ key: "variant_b", value: "B", valueKnown: true }],
      controlValue: "control",
    };
    const exp = {
      ...base.experiment,
      variants: ["control", "variant_b"],
    };

    const res = resolveWinner("variant_b", flag, exp);
    expect(res).toEqual({
      status: "resolved",
      winner: { kind: "variant", key: "variant_b", value: "B" },
    });

    if (res.status !== "resolved") return;
    const mod = applyCodemod({
      file: "src/app.ts",
      content: "export const cta = flagsmith.getValue('checkout_v3') === 'B' ? 'win' : 'lose';\n",
      flagKey: "checkout_v3",
      winner: res.winner,
      variantValues: getKnownVariationValues(flag),
    });
    expect(mod.changed).toBe(true);
    expect(mod.output).toBe("export const cta = 'win';\n");
  });

  it("WIN-2: --winner rollout uses Flagsmith recorded completion rollout or yields WINNER_MISSING when absent", () => {
    const base = makeReadyInput();
    const res = resolveWinner("rollout", base.flag, base.experiment);
    expect(res).toEqual({
      status: "resolved",
      winner: { kind: "variant", key: "B", value: "B" },
    });

    const noRollout = resolveWinner("rollout", base.flag, {
      ...base.experiment,
      rolloutDecision: null,
      rolloutVariantId: null,
      rolloutKey: null,
    });
    expect(noRollout).toEqual({
      status: "error",
      reasonCode: "WINNER_MISSING",
      detail: "Experiment has no recorded rollout decision/variant",
    });

    const controlRollout = resolveWinner("rollout", base.flag, {
      ...base.experiment,
      rolloutDecision: "control",
      rolloutKey: "control",
    });
    expect(controlRollout).toEqual({
      status: "resolved",
      winner: { kind: "variant", key: "control", value: "control" },
    });
  });

  it("WIN-3: valid key with missing/null served value yields BLOCKED (WINNER_VALUE_UNKNOWN)", () => {
    const base = makeReadyInput();
    const flag = {
      ...base.flag,
      variants: ["control", "variant_b"],
      variations: [{ key: "variant_b", value: null, valueKnown: false }],
    };
    const res = resolveWinner("variant_b", flag, {
      ...base.experiment,
      variants: ["control", "variant_b"],
    });
    expect(res.status).toBe("error");
    if (res.status === "error") {
      expect(res.reasonCode).toBe("WINNER_VALUE_UNKNOWN");
    }

    const report = evaluateReadiness(
      makeReadyInput({
        flag,
        winner: null,
        winnerResolutionError: "WINNER_VALUE_UNKNOWN",
      }),
    );
    expect(report.decision).toBe("BLOCKED");
    expect(report.reasons.map((r) => r.code)).toContain("WINNER_VALUE_UNKNOWN");
  });

  it("WIN-4: variant_ternary literal matching no known variation value becomes literal_matches_no_variant and is untouched", () => {
    const base = makeReadyInput();
    const variantValues = getKnownVariationValues(base.flag);
    const src = "export const cta = flagsmith.getValue('checkout_v3') === 'GHOST' ? 'x' : 'y';\n";
    const scan = scanSources([{ path: "src/app.ts", content: src }], {
      flagKey: "checkout_v3",
      variantValues,
    });
    expect(scan.supportedRefs).toHaveLength(0);
    expect(scan.uncertainRefs.map((r) => r.reason)).toContain("literal_matches_no_variant");

    const mod = applyCodemod({
      file: "src/app.ts",
      content: src,
      flagKey: "checkout_v3",
      winner: { kind: "variant", key: "B", value: "B" },
      variantValues,
    });
    expect(mod.changed).toBe(false);
    expect(mod.output).toBe(src);
  });

  it.todo("WIN-5 [P1]: typed number and boolean variation values and literal_type_mismatch");

  it("SNP-1: snapshot builder is deterministic for fixed inputs and clock and contains no credentials", () => {
    const inst = makeReadyInput().instance;
    const fixed = () => new Date("2026-11-28T10:00:00.000Z");
    const a = buildSrmSnapshot({
      instance: inst,
      experimentId: "3",
      results: { asOf: "2026-11-28T09:59:00Z", isFinal: false, srmPValue: 0.44, exposures: { control: 100, B: 105 } },
      now: fixed,
    });
    const b = buildSrmSnapshot({
      instance: inst,
      experimentId: "3",
      results: { asOf: "2026-11-28T09:59:00Z", isFinal: false, srmPValue: 0.44, exposures: { control: 100, B: 105 } },
      now: fixed,
    });
    expect(a).toEqual(b);
    expect(JSON.stringify(a)).not.toContain("Api-Key");
  });

  it("SNP-2: property test — tampered hash or mismatched instance/project/experiment invalidates snapshot", () => {
    const inst = makeReadyInput().instance;
    const snap = buildSrmSnapshot({
      instance: inst,
      experimentId: "3",
      results: { asOf: null, isFinal: false, srmPValue: 0.51, exposures: { control: 100, B: 100 } },
      now: () => new Date("2026-11-28T10:00:00.000Z"),
    });

    expect(verifySrmSnapshot(snap, { instance: inst, experimentId: "3" }).valid).toBe(true);
    expect(
      verifySrmSnapshot(snap, { instance: { ...inst, projectId: "99" }, experimentId: "3" }).valid,
    ).toBe(false);
    expect(verifySrmSnapshot(snap, { instance: inst, experimentId: "99" }).valid).toBe(false);

    fc.assert(
      fc.property(fc.double({ min: 0.01, max: 0.99, noNaN: true }), (alteredP) => {
        const tampered = {
          ...snap,
          results: { ...snap.results, srmPValue: alteredP },
        };
        expect(verifySrmSnapshot(tampered, { instance: inst, experimentId: "3" }).valid).toBe(
          false,
        );
      }),
    );
  });

  it("SNP-3: failing snapshot (srmPValue < 0.001) keeps readiness BLOCKED even when live SRM is null", () => {
    const base = makeReadyInput();
    const failSnap = buildSrmSnapshot({
      instance: base.instance,
      experimentId: "3",
      results: { asOf: "2026-11-28T09:30:00Z", isFinal: false, srmPValue: 0.0002, exposures: { control: 500, B: 200 } },
      now: () => new Date("2026-11-28T09:31:00Z"),
    });

    const blocked = evaluateReadiness(
      makeReadyInput({
        experiment: { ...base.experiment, srm: "unknown", srmPValue: null },
        snapshot: failSnap,
      }),
    );
    expect(blocked.decision).toBe("BLOCKED");
    expect(blocked.reasons.map((r) => r.code)).toContain("SRM_FAILED");

    const nullSnap = buildSrmSnapshot({
      instance: base.instance,
      experimentId: "3",
      results: { asOf: "2026-11-28T09:30:00Z", isFinal: false, srmPValue: null, exposures: { control: 100, B: 100 } },
      now: () => new Date("2026-11-28T09:31:00Z"),
    });
    const stillUnknown = evaluateReadiness(
      makeReadyInput({
        experiment: { ...base.experiment, srm: "unknown", srmPValue: null },
        snapshot: nullSnap,
      }),
    );
    expect(stillUnknown.reasons.map((r) => r.code)).toContain("SRM_UNKNOWN");
  });
});
