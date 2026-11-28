import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  normalizeDependencies,
  normalizeEnvironmentFlag,
  normalizeExperiment,
  normalizeFlag,
  normalizeHealth,
} from "../src/flagsmith/normalizers.js";
import {
  assertCliVersionSupported,
  FlagsmithAdapterError,
  mapCliFailure,
  redactSecrets,
  resolveCredentialEnvVar,
  validateApiPath,
  validateFeatureName,
} from "../src/flagsmith/runner.js";

function loadCaptured(file: string): unknown {
  const full = path.resolve(process.cwd(), "tests/fixtures/captured", file);
  return (JSON.parse(fs.readFileSync(full, "utf8")) as { data: unknown }).data;
}

describe("Flagsmith Adapter, Normalizers & Security (ADP-*, SEC-*)", () => {
  it("ADP-1 & ADP-3: resolves host-scoped credential env var for self-hosted URLs and standard key for cloud", () => {
    expect(resolveCredentialEnvVar("http://localhost:8000")).toBe(
      "FLAGSMITH_API_KEY_localhost_8000",
    );
    expect(resolveCredentialEnvVar("https://api.flagsmith.com")).toBe(
      "FLAGSMITH_API_KEY",
    );
  });

  it("ADP-2: validates feature names and API paths, rejecting injection, option-shaped, and traversal input", () => {
    expect(() => validateFeatureName("checkout_v3")).not.toThrow();
    expect(() => validateFeatureName("--archive")).toThrow();
    expect(() => validateFeatureName("foo;ls")).toThrow();
    expect(() => validateFeatureName("../secret")).toThrow();

    expect(() => validateApiPath("api/v1/projects/1/tags/")).not.toThrow();
    expect(() => validateApiPath("api/v1/../../etc/passwd")).toThrow();
    expect(() => validateApiPath("-X")).toThrow();
  });

  it("ADP-4 & ADP-6: maps CLI failures to typed codes and rejects CLI versions < 2 with CLI_TOO_OLD", () => {
    expect(mapCliFailure("", null, "ENOENT").code).toBe("CLI_NOT_FOUND");
    expect(mapCliFailure("401 Unauthorized", 1).code).toBe("AUTH");
    expect(mapCliFailure("429 Too Many Requests", 1).code).toBe("RATE_LIMITED");
    expect(mapCliFailure("", null, "ETIMEDOUT").code).toBe("TIMEOUT");
    let oldCliErr: unknown;
    try {
      assertCliVersionSupported("flagsmith version v1.9.0");
    } catch (e) {
      oldCliErr = e;
    }
    expect(oldCliErr).toBeInstanceOf(FlagsmithAdapterError);
    expect((oldCliErr as FlagsmithAdapterError).code).toBe("CLI_TOO_OLD");
    expect(() => assertCliVersionSupported("flagsmith version v2.0.0")).not.toThrow();
  });

  it("ADP-5: normalizers parse real captured payloads and degrade missing/corrupt data to unknown without throwing", () => {
    const exp = normalizeExperiment(
      loadCaptured("experiment.json"),
      loadCaptured("experiment-results.json"),
    );
    expect(exp.status).toBe("completed");
    expect(exp.resultsAvailable).toBe(true);
    expect(exp.srm).toBe("unknown"); // real Flagsmith 2.295.2 srm_p_value: null
    expect(exp.sample).toBe("sufficient");

    const prod = normalizeEnvironmentFlag("production", loadCaptured("flag-prod.json"));
    const dev = normalizeEnvironmentFlag("development", loadCaptured("flag-dev.json"));
    expect(prod.served).toEqual({ kind: "variant", value: "B" });
    expect(dev.served).toEqual({ kind: "split" });
    expect(prod.identityOverrides).toEqual({ status: "enumerated", count: 0 });

    const protFlag = normalizeFlag(
      loadCaptured("feature-protected-api.json"),
      loadCaptured("project-tags.json"),
    );
    expect(protFlag.tags[0]?.isPermanent).toBe(true);

    const deps = normalizeDependencies(loadCaptured("dependents.json"));
    expect(deps).toEqual({ status: "none" });

    const health = normalizeHealth(loadCaptured("feature-health.json"), 3);
    expect(health).toBe("healthy");

    // Disabled multivariate flag must NOT report stale variant weights as serving the winner
    const disabledMv = normalizeEnvironmentFlag("staging", {
      feature: "checkout_v3",
      type: "multivariate",
      enabled: false,
      value: "control",
      segment_overrides: 0,
      identity_overrides: 0,
      variants: [{ id: 2, value: "B", weight: 100, key: "B" }],
    });
    expect(disabledMv.served).not.toEqual({ kind: "variant", value: "B" });

    // Corrupt/null inputs degrade safely without throwing
    expect(() => normalizeExperiment(null, null)).not.toThrow();
    expect(normalizeExperiment(null, null).status).toBe("unknown");
    expect(normalizeDependencies(null).status).toBe("unknown");
  });

  it("SEC-1 & SEC-2: redacts all secret patterns including host-scoped FLAGSMITH_API_KEY_*", () => {
    const raw =
      "Authorization: Api-Key ser_secret_123 Bearer tok_abc FLAGSMITH_API_KEY_localhost_8000=supersecret";
    const cleaned = redactSecrets(raw, ["supersecret"]);
    expect(cleaned).not.toContain("ser_secret_123");
    expect(cleaned).not.toContain("tok_abc");
    expect(cleaned).not.toContain("supersecret");
  });
});
