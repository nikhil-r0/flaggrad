import type { FlagsmithClient } from "../types.js";
import type { RunnerOptions } from "./runner.js";

export class FlagsmithCli implements FlagsmithClient {
  constructor(private readonly options: RunnerOptions = {}) {}

  getOptions(): RunnerOptions {
    return this.options;
  }

  async getCliVersion(): Promise<string> {
    throw new Error("Not implemented: FlagsmithCli.getCliVersion");
  }

  async getFeature(_name: string): Promise<unknown> {
    throw new Error("Not implemented: FlagsmithCli.getFeature");
  }

  async listFeatures(_opts?: { includeArchived?: boolean }): Promise<unknown> {
    throw new Error("Not implemented: FlagsmithCli.listFeatures");
  }

  async getProjectFeature(_projectId: string, _featureId: number): Promise<unknown> {
    throw new Error("Not implemented: FlagsmithCli.getProjectFeature");
  }

  async listProjectTags(_projectId: string): Promise<unknown> {
    throw new Error("Not implemented: FlagsmithCli.listProjectTags");
  }

  async getFlagInEnvironment(_feature: string, _envKey: string): Promise<unknown> {
    throw new Error("Not implemented: FlagsmithCli.getFlagInEnvironment");
  }

  async getExperiment(_envKey: string, _experimentId: string): Promise<unknown> {
    throw new Error("Not implemented: FlagsmithCli.getExperiment");
  }

  async getExperimentResults(_envKey: string, _experimentId: string): Promise<unknown> {
    throw new Error("Not implemented: FlagsmithCli.getExperimentResults");
  }

  async getFeatureDependents(_envKey: string, _featureId: number): Promise<unknown> {
    throw new Error("Not implemented: FlagsmithCli.getFeatureDependents");
  }

  async getFeatureHealthEvents(_projectId: string): Promise<unknown> {
    throw new Error("Not implemented: FlagsmithCli.getFeatureHealthEvents");
  }

  async archiveFeature(_name: string): Promise<void> {
    throw new Error("Not implemented: FlagsmithCli.archiveFeature");
  }
}
