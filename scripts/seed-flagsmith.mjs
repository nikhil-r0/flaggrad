#!/usr/bin/env node
/**
 * Idempotent one-command seed script for self-hosted Flagsmith Docker (v2.295.2).
 * Creates/reuses org, Master API key, project, Development + Production envs,
 * protected_checkout (permanent tag), checkout_v3 (completed experiment with 200 exposures),
 * and prints non-secret shell exports for running E2E and demo scenarios.
 */

const BASE = process.env.FLAGSMITH_API_URL ?? "http://localhost:8000";
const EMAIL = process.env.FLAGGRAD_SEED_EMAIL ?? "flaggrad-e2e@example.com";
const PASSWORD = process.env.FLAGGRAD_SEED_PASSWORD ?? "FlagGradE2E!Password123";

async function http(method, path, body, headers = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = new Error(`${method} ${path} -> ${res.status}: ${text}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function listOf(resp) {
  return Array.isArray(resp) ? resp : resp?.results ?? [];
}

async function main() {
  try {
    await http("POST", "/api/v1/auth/users/", {
      email: EMAIL,
      password: PASSWORD,
      re_password: PASSWORD,
      first_name: "FlagGrad",
      last_name: "Demo",
    });
  } catch (e) {
    if (e.status !== 400) throw e;
  }

  const login = await http("POST", "/api/v1/auth/login/", { email: EMAIL, password: PASSWORD });
  const auth = { Authorization: `Token ${login.key}` };

  const orgs = listOf(await http("GET", "/api/v1/organisations/", undefined, auth));
  const org =
    orgs.find((o) => o.name === "FlagGrad Org") ??
    orgs[0] ??
    (await http("POST", "/api/v1/organisations/", { name: "FlagGrad Org" }, auth));

  const existingKeys = listOf(
    await http("GET", `/api/v1/organisations/${org.id}/master-api-keys/`, undefined, auth),
  );
  for (const k of existingKeys) {
    if (k.name && (k.name.startsWith("flaggrad-seed-") || k.name === "flaggrad-seed-key")) {
      try {
        await http("DELETE", `/api/v1/organisations/${org.id}/master-api-keys/${k.id}/`, undefined, auth);
      } catch {
        // ignore deletion failure on older key
      }
    }
  }

  const mkey = await http(
    "POST",
    `/api/v1/organisations/${org.id}/master-api-keys/`,
    { name: "flaggrad-seed-key", is_admin: true },
    auth,
  );

  const projects = listOf(await http("GET", "/api/v1/projects/", undefined, auth));
  const project =
    projects.find((p) => p.name === "FlagGrad Demo") ??
    (await http("POST", "/api/v1/projects/", { name: "FlagGrad Demo", organisation: org.id }, auth));

  let envs = listOf(await http("GET", `/api/v1/environments/?project=${project.id}`, undefined, auth));
  if (envs.length === 0) {
    await http("POST", "/api/v1/environments/", { name: "Development", project: project.id }, auth);
    await http("POST", "/api/v1/environments/", { name: "Production", project: project.id }, auth);
    envs = listOf(await http("GET", `/api/v1/environments/?project=${project.id}`, undefined, auth));
  }
  const prod = envs.find((e) => e.name.toLowerCase() === "production") ?? envs[0];
  const dev = envs.find((e) => e.name.toLowerCase() === "development") ?? envs[envs.length - 1];

  const tags = listOf(await http("GET", `/api/v1/projects/${project.id}/tags/`, undefined, auth));
  const permTag =
    tags.find((t) => t.label === "permanent") ??
    (await http(
      "POST",
      `/api/v1/projects/${project.id}/tags/`,
      { label: "permanent", color: "#FF0000", is_permanent: true },
      auth,
    ));

  const feats = listOf(await http("GET", `/api/v1/projects/${project.id}/features/`, undefined, auth));
  let protectedFeat = feats.find((f) => f.name === "protected_checkout");
  if (!protectedFeat) {
    protectedFeat = await http(
      "POST",
      `/api/v1/projects/${project.id}/features/`,
      { name: "protected_checkout", type: "STANDARD", default_enabled: false, tags: [permTag.id] },
      auth,
    );
  }

  let feat = feats.find((f) => f.name === "checkout_v3");
  if (!feat) {
    feat = await http(
      "POST",
      `/api/v1/projects/${project.id}/features/`,
      {
        name: "checkout_v3",
        type: "MULTIVARIATE",
        initial_value: "control",
        default_enabled: true,
        multivariate_options: [{ type: "unicode", string_value: "B", default_percentage_allocation: 50 }],
      },
      auth,
    );
    const vid = feat.multivariate_options[0].id;
    await http(
      "PATCH",
      `/api/v1/projects/${project.id}/features/${feat.id}/mv-options/${vid}/`,
      { key: "B", type: "unicode", string_value: "B", default_percentage_allocation: 50, feature: feat.id },
      auth,
    );
  }

  let keyDiffFeat = feats.find((f) => f.name === "checkout_key_diff");
  if (!keyDiffFeat) {
    keyDiffFeat = await http(
      "POST",
      `/api/v1/projects/${project.id}/features/`,
      {
        name: "checkout_key_diff",
        type: "MULTIVARIATE",
        initial_value: "Control CTA",
        default_enabled: true,
        multivariate_options: [
          { type: "unicode", string_value: "Express CTA", default_percentage_allocation: 50 },
        ],
      },
      auth,
    );
    const kdVid = keyDiffFeat.multivariate_options[0].id;
    await http(
      "PATCH",
      `/api/v1/projects/${project.id}/features/${keyDiffFeat.id}/mv-options/${kdVid}/`,
      {
        key: "variant_express",
        type: "unicode",
        string_value: "Express CTA",
        default_percentage_allocation: 50,
        feature: keyDiffFeat.id,
      },
      auth,
    );
  }

  const conns = listOf(
    await http("GET", `/api/v1/environments/${prod.api_key}/warehouse-connections/`, undefined, auth),
  );
  if (conns.length === 0) {
    await http(
      "POST",
      `/api/v1/environments/${prod.api_key}/warehouse-connections/`,
      { warehouse_type: "postgres", config: { source: "flagsmith_database" } },
      auth,
    );
  }

  const metrics = listOf(
    await http("GET", `/api/v1/environments/${prod.api_key}/experiment-metrics/`, undefined, auth),
  );
  const metric =
    metrics.find((m) => m.name === "checkout_completed") ??
    (await http(
      "POST",
      `/api/v1/environments/${prod.api_key}/experiment-metrics/`,
      {
        name: "checkout_completed",
        aggregation: "occurrence",
        direction: "up",
        definition: { version: 1, event: "checkout_completed" },
      },
      auth,
    ));

  const exps = listOf(
    await http("GET", `/api/v1/environments/${prod.api_key}/experiments/`, undefined, auth),
  );
  let exp = exps.find((x) => x.name === "checkout_v3_test");
  if (!exp) {
    const vid = feat.multivariate_options[0].id;
    exp = await http(
      "POST",
      `/api/v1/environments/${prod.api_key}/experiments/`,
      {
        feature: feat.id,
        name: "checkout_v3_test",
        hypothesis: "Variant B increases checkout conversion.",
        metrics: [{ metric: metric.id, expected_direction: "increase" }],
        experiment_rollout: {
          enabled: true,
          rollout_percentage: 100,
          feature_state_value: { type: "string", value: "control" },
          multivariate_feature_state_values: [{ multivariate_feature_option: vid, percentage_allocation: 50 }],
        },
      },
      auth,
    );
    await http("POST", `/api/v1/environments/${prod.api_key}/experiments/${exp.id}/start/`, {}, auth);
    await new Promise((r) => setTimeout(r, 1500));

    const nowMs = Date.now() - 200;
    const events = [];
    for (let i = 0; i < 100; i++) {
      events.push({ event: "$flag_exposure", feature_name: "checkout_v3", identifier: `seed_c_${i}`, value: "control", timestamp: nowMs + i });
      if (i < 20) events.push({ event: "checkout_completed", identifier: `seed_c_${i}`, timestamp: nowMs + 120 + i });
      events.push({ event: "$flag_exposure", feature_name: "checkout_v3", identifier: `seed_b_${i}`, value: "B", timestamp: nowMs + i });
      if (i < 45) events.push({ event: "checkout_completed", identifier: `seed_b_${i}`, timestamp: nowMs + 120 + i });
    }
    await http("POST", "/api/v1/events/", { events }, { "X-Environment-Key": prod.api_key });
    await new Promise((r) => setTimeout(r, 1500));
    await http("POST", `/api/v1/environments/${prod.api_key}/experiments/${exp.id}/results/refresh/`, {}, auth);
    await new Promise((r) => setTimeout(r, 2500));
    exp = await http(
      "POST",
      `/api/v1/environments/${prod.api_key}/experiments/${exp.id}/complete/`,
      { rollout_decision: "variant", rollout_variant: vid },
      auth,
    );
  }

  let protectedExp = exps.find((x) => x.name === "protected_checkout_test");
  if (!protectedExp) {
    try {
      protectedExp = await http(
        "POST",
        `/api/v1/environments/${prod.api_key}/experiments/`,
        {
          feature: protectedFeat.id,
          name: "protected_checkout_test",
          hypothesis: "Testing protected checkout rollout.",
          metrics: [{ metric: metric.id, expected_direction: "increase" }],
          experiment_rollout: {
            enabled: true,
            rollout_percentage: 100,
            feature_state_value: { type: "bool", value: true },
          },
        },
        auth,
      );
    } catch {
      // ignore if experiment exists
    }
  }

  const hostPort = new URL(BASE).host.replace(/[:.-]/g, "_");
  console.log("Seed ready:");
  console.log(`  export FLAGSMITH_API_URL=${BASE}`);
  console.log(`  export FLAGSMITH_API_KEY_${hostPort}=${mkey.key}`);
  console.log(`  export FLAGSMITH_ORGANISATION=${org.id}`);
  console.log(`  export FLAGSMITH_PROJECT=${project.id}`);
  console.log(`  export FLAGSMITH_ENVIRONMENT=${prod.api_key}`);
  console.log(`  export FLAGGRAD_DEV_ENV=${dev.api_key}`);
  console.log(`  export FLAGGRAD_E2E_EXPERIMENT_ID=${exp.id}`);
  if (protectedExp) {
    console.log(`  export FLAGGRAD_PROTECTED_EXPERIMENT_ID=${protectedExp.id}`);
  }

  let keyDiffExp = exps.find((x) => x.name === "checkout_key_diff_test");
  if (!keyDiffExp && keyDiffFeat?.multivariate_options?.[0]?.id) {
    const kdVid = keyDiffFeat.multivariate_options[0].id;
    keyDiffExp = await http(
      "POST",
      `/api/v1/environments/${prod.api_key}/experiments/`,
      {
        feature: keyDiffFeat.id,
        name: "checkout_key_diff_test",
        hypothesis: "Express CTA (key=variant_express) wins checkout conversions.",
        metrics: [{ metric: metric.id, expected_direction: "increase" }],
        experiment_rollout: {
          enabled: true,
          rollout_percentage: 100,
          feature_state_value: { type: "string", value: "Control CTA" },
          multivariate_feature_state_values: [
            { multivariate_feature_option: kdVid, percentage_allocation: 50 },
          ],
        },
      },
      auth,
    );
    await http("POST", `/api/v1/environments/${prod.api_key}/experiments/${keyDiffExp.id}/start/`, {}, auth);
    await new Promise((r) => setTimeout(r, 1500));
    const nowMs = Date.now() - 200;
    const events = [];
    for (let i = 0; i < 100; i++) {
      events.push({ event: "$flag_exposure", feature_name: "checkout_key_diff", identifier: `kd_c_${i}`, value: "control", timestamp: nowMs + i });
      if (i < 20) events.push({ event: "checkout_completed", identifier: `kd_c_${i}`, timestamp: nowMs + 120 + i });
      events.push({ event: "$flag_exposure", feature_name: "checkout_key_diff", identifier: `kd_e_${i}`, value: "variant_express", timestamp: nowMs + i });
      if (i < 45) events.push({ event: "checkout_completed", identifier: `kd_e_${i}`, timestamp: nowMs + 120 + i });
    }
    await http("POST", "/api/v1/events/", { events }, { "X-Environment-Key": prod.api_key });
    await new Promise((r) => setTimeout(r, 1500));
    await http("POST", `/api/v1/environments/${prod.api_key}/experiments/${keyDiffExp.id}/results/refresh/`, {}, auth);
    await new Promise((r) => setTimeout(r, 2500));
    keyDiffExp = await http(
      "POST",
      `/api/v1/environments/${prod.api_key}/experiments/${keyDiffExp.id}/complete/`,
      { rollout_decision: "variant", rollout_variant: kdVid },
      auth,
    );
  }
  if (keyDiffExp) {
    console.log(`  export FLAGGRAD_KEY_DIFF_EXPERIMENT_ID=${keyDiffExp.id}`);
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
