import type { FlagsmithClient } from "../types.js";
import {
  assertCliVersionSupported,
  FlagsmithAdapterError,
  redactSecrets,
  runFlagsmithCli,
  validateApiPath,
  validateFeatureName,
  type RunnerOptions,
} from "./runner.js";

export class FlagsmithCli implements FlagsmithClient {
  private versionChecked = false;

  constructor(private readonly options: RunnerOptions = {}) {}

  getOptions(): RunnerOptions {
    return this.options;
  }

  private parseJson(stdout: string, context: string): unknown {
    try {
      return JSON.parse(stdout);
    } catch {
      const safe = redactSecrets(
        stdout.slice(0, 200),
        this.options.apiKey ? [this.options.apiKey] : [],
      );
      throw new FlagsmithAdapterError(
        "BAD_OUTPUT",
        `Invalid JSON from Flagsmith CLI (${context}): ${safe}`,
      );
    }
  }

  private async ensureVersion(): Promise<void> {
    if (this.versionChecked) return;
    await this.getCliVersion();
    this.versionChecked = true;
  }

  async getCliVersion(): Promise<string> {
    const out = await runFlagsmithCli(["--version"], this.options);
    assertCliVersionSupported(out);
    return out.trim();
  }

  async getFeature(name: string): Promise<unknown> {
    validateFeatureName(name);
    await this.ensureVersion();
    const out = await runFlagsmithCli(["feature", "get", name, "--json"], this.options);
    return this.parseJson(out, "feature get");
  }

  async listFeatures(opts?: { includeArchived?: boolean }): Promise<unknown> {
    await this.ensureVersion();
    const args = ["feature", "list"];
    if (opts?.includeArchived) args.push("--include-archived");
    args.push("--json");
    const out = await runFlagsmithCli(args, this.options);
    return this.parseJson(out, "feature list");
  }

  async getProjectFeature(projectId: string, featureId: number): Promise<unknown> {
    const apiPath = `api/v1/projects/${encodeURIComponent(projectId)}/features/${featureId}/`;
    validateApiPath(apiPath);
    await this.ensureVersion();
    const out = await runFlagsmithCli(["api", apiPath, "--json"], this.options);
    return this.parseJson(out, "project feature");
  }

  async listProjectTags(projectId: string): Promise<unknown> {
    const apiPath = `api/v1/projects/${encodeURIComponent(projectId)}/tags/`;
    validateApiPath(apiPath);
    await this.ensureVersion();
    const out = await runFlagsmithCli(["api", apiPath, "--json"], this.options);
    return this.parseJson(out, "project tags");
  }

  async listProjectEnvironments(projectId: string): Promise<unknown> {
    const apiPath = `api/v1/environments/?project=${encodeURIComponent(projectId)}`;
    validateApiPath(apiPath);
    await this.ensureVersion();
    const out = await runFlagsmithCli(["api", apiPath, "--json"], this.options);
    return this.parseJson(out, "project environments");
  }

  async listExperiments(envKey: string): Promise<unknown> {
    const apiPath = `api/v1/environments/${encodeURIComponent(envKey)}/experiments/`;
    validateApiPath(apiPath);
    await this.ensureVersion();
    const out = await runFlagsmithCli(["api", apiPath, "--json"], this.options);
    return this.parseJson(out, "experiments list");
  }

  async getWarehouseConnections(envKey: string): Promise<unknown> {
    const apiPath = `api/v1/environments/${encodeURIComponent(envKey)}/warehouse-connections/`;
    validateApiPath(apiPath);
    await this.ensureVersion();
    const out = await runFlagsmithCli(["api", apiPath, "--json"], this.options);
    return this.parseJson(out, "warehouse connections");
  }

  async getFlagInEnvironment(feature: string, envKey: string): Promise<unknown> {
    validateFeatureName(feature);
    validateApiPath(envKey);
    await this.ensureVersion();
    const out = await runFlagsmithCli(
      ["flag", "get", feature, "-e", envKey, "--json"],
      this.options,
    );
    return this.parseJson(out, "flag get");
  }

  async getExperiment(envKey: string, experimentId: string): Promise<unknown> {
    const apiPath = `api/v1/environments/${encodeURIComponent(envKey)}/experiments/${encodeURIComponent(experimentId)}/`;
    validateApiPath(apiPath);
    await this.ensureVersion();
    const out = await runFlagsmithCli(["api", apiPath, "--json"], this.options);
    return this.parseJson(out, "experiment get");
  }

  async getExperimentResults(envKey: string, experimentId: string): Promise<unknown> {
    const apiPath = `api/v1/environments/${encodeURIComponent(envKey)}/experiments/${encodeURIComponent(experimentId)}/results/`;
    validateApiPath(apiPath);
    await this.ensureVersion();
    const out = await runFlagsmithCli(["api", apiPath, "--json"], this.options);
    return this.parseJson(out, "experiment results");
  }

  async getFeatureDependents(envKey: string, featureId: number): Promise<unknown> {
    const apiPath = `api/v1/environments/${encodeURIComponent(envKey)}/features/${featureId}/dependents/`;
    validateApiPath(apiPath);
    await this.ensureVersion();
    const out = await runFlagsmithCli(["api", apiPath, "--json"], this.options);
    return this.parseJson(out, "feature dependents");
  }

  async getFeatureHealthEvents(projectId: string): Promise<unknown> {
    const apiPath = `api/v1/projects/${encodeURIComponent(projectId)}/feature-health/events/`;
    validateApiPath(apiPath);
    await this.ensureVersion();
    const out = await runFlagsmithCli(["api", apiPath, "--json"], this.options);
    return this.parseJson(out, "feature health events");
  }

  async archiveFeature(name: string): Promise<void> {
    validateFeatureName(name);
    await this.ensureVersion();
    await runFlagsmithCli(
      ["feature", "update", name, "--archive", "--yes"],
      this.options,
    );
  }
}
