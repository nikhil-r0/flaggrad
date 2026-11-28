import type { CliEnvelope, FlagsmithClient, RepoGateway } from "./types.js";

export interface CommandDependencies {
  flagsmith: FlagsmithClient;
  repo: RepoGateway;
  apiUrl?: string;
  organisationId?: string;
  projectId?: string;
  writeStdout?: (text: string) => void;
  writeFile?: (path: string, content: string) => Promise<void>;
  readFile?: (path: string) => Promise<string>;
}

export async function runCliCommand(
  _argv: string[],
  _deps: CommandDependencies,
): Promise<CliEnvelope> {
  throw new Error("Not implemented: runCliCommand");
}
