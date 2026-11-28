import fs from "node:fs";
import path from "node:path";
import type { FlagsmithClient } from "../../src/types.js";

function loadCaptured(filename: string): unknown {
  const full = path.resolve(
    process.cwd(),
    "tests/fixtures/captured",
    filename,
  );
  const parsed = JSON.parse(fs.readFileSync(full, "utf8")) as { data: unknown };
  return structuredClone(parsed.data);
}

export interface FakeFlagsmithOptions {
  cliVersion?: string;
  experiment?: unknown;
  experimentsById?: Record<string, unknown>;
  experimentsList?: unknown;
  experimentResults?: unknown;
  feature?: unknown;
  featureList?: unknown;
  projectFeature?: unknown;
  projectTags?: unknown;
  projectEnvironments?: unknown;
  warehouseConnections?: unknown;
  flagsByEnv?: Record<string, unknown>;
  dependents?: unknown;
  healthEvents?: unknown;
  onCall?: (method: string, args: unknown[]) => void;
  failWith?: Partial<Record<keyof FlagsmithClient, Error>>;
}

export class FakeFlagsmithCli implements FlagsmithClient {
  public readonly readCalls: Array<{ method: string; args: unknown[] }> = [];
  public readonly mutatingCalls: Array<{ method: string; args: unknown[] }> = [];

  private readonly opts: FakeFlagsmithOptions;

  constructor(opts: FakeFlagsmithOptions = {}) {
    this.opts = opts;
  }

  private recordRead(method: keyof FlagsmithClient, ...args: unknown[]): void {
    this.readCalls.push({ method, args });
    this.opts.onCall?.(method, args);
    const err = this.opts.failWith?.[method];
    if (err) throw err;
  }

  async getCliVersion(): Promise<string> {
    this.recordRead("getCliVersion");
    return this.opts.cliVersion ?? "2.0.0";
  }

  async getFeature(name: string): Promise<unknown> {
    this.recordRead("getFeature", name);
    return structuredClone(this.opts.feature ?? loadCaptured("feature.json"));
  }

  async listFeatures(opts?: { includeArchived?: boolean }): Promise<unknown> {
    this.recordRead("listFeatures", opts);
    return structuredClone(this.opts.featureList ?? loadCaptured("feature-list.json"));
  }

  async getProjectFeature(projectId: string, featureId: number): Promise<unknown> {
    this.recordRead("getProjectFeature", projectId, featureId);
    return structuredClone(
      this.opts.projectFeature ?? loadCaptured("feature-api.json"),
    );
  }

  async listProjectTags(projectId: string): Promise<unknown> {
    this.recordRead("listProjectTags", projectId);
    return structuredClone(this.opts.projectTags ?? loadCaptured("project-tags.json"));
  }

  async listProjectEnvironments(projectId: string): Promise<unknown> {
    this.recordRead("listProjectEnvironments", projectId);
    return structuredClone(
      this.opts.projectEnvironments ?? loadCaptured("environments.json"),
    );
  }

  async listExperiments(envKey: string): Promise<unknown> {
    this.recordRead("listExperiments", envKey);
    return structuredClone(
      this.opts.experimentsList ?? loadCaptured("experiments-list.json"),
    );
  }

  async getWarehouseConnections(envKey: string): Promise<unknown> {
    this.recordRead("getWarehouseConnections", envKey);
    return structuredClone(
      this.opts.warehouseConnections ?? loadCaptured("warehouse-connections.json"),
    );
  }

  async getFlagInEnvironment(feature: string, envKey: string): Promise<unknown> {
    this.recordRead("getFlagInEnvironment", feature, envKey);
    if (this.opts.flagsByEnv && envKey in this.opts.flagsByEnv) {
      return structuredClone(this.opts.flagsByEnv[envKey]);
    }
    if (
      envKey.toLowerCase().includes("dev") ||
      envKey === "ConfXg6L4TVgv3Fgmnum2v" ||
      envKey === "<DEV_ENV_KEY>"
    ) {
      return loadCaptured("flag-dev.json");
    }
    return loadCaptured("flag-prod.json");
  }

  async getExperiment(envKey: string, experimentId: string): Promise<unknown> {
    this.recordRead("getExperiment", envKey, experimentId);
    if (this.opts.experimentsById && experimentId in this.opts.experimentsById) {
      return structuredClone(this.opts.experimentsById[experimentId]);
    }
    return structuredClone(this.opts.experiment ?? loadCaptured("experiment.json"));
  }

  async getExperimentResults(envKey: string, experimentId: string): Promise<unknown> {
    this.recordRead("getExperimentResults", envKey, experimentId);
    return structuredClone(
      this.opts.experimentResults ?? loadCaptured("experiment-results.json"),
    );
  }

  async getFeatureDependents(envKey: string, featureId: number): Promise<unknown> {
    this.recordRead("getFeatureDependents", envKey, featureId);
    return structuredClone(this.opts.dependents ?? loadCaptured("dependents.json"));
  }

  async getFeatureHealthEvents(projectId: string): Promise<unknown> {
    this.recordRead("getFeatureHealthEvents", projectId);
    return structuredClone(
      this.opts.healthEvents ?? loadCaptured("feature-health.json"),
    );
  }

  async archiveFeature(name: string): Promise<void> {
    this.mutatingCalls.push({ method: "archiveFeature", args: [name] });
    this.opts.onCall?.("archiveFeature", [name]);
    const err = this.opts.failWith?.archiveFeature;
    if (err) throw err;
  }
}
