#!/usr/bin/env node
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { FlagsmithCli } from "./flagsmith/cli.js";
import { redactSecrets, resolveCredentialEnvVar } from "./flagsmith/runner.js";
import { GitRepo } from "./repo.js";
import { main as runMain } from "./cli.js";
import type { CommandDependencies } from "./commands.js";
import type { CliEnvelope } from "./types.js";

function extractRepoArg(argv: string[]): string {
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i]!;
    if (tok === "--repo" && argv[i + 1]) return argv[i + 1]!;
    if (tok.startsWith("--repo=")) return tok.slice("--repo=".length);
  }
  return process.cwd();
}

export async function runBin(
  argv: string[] = process.argv.slice(2),
  overrides: Partial<CommandDependencies> = {},
): Promise<CliEnvelope> {
  const apiUrl =
    overrides.apiUrl ??
    process.env.FLAGSMITH_API_URL ??
    "https://api.flagsmith.com";
  const credVar = resolveCredentialEnvVar(apiUrl);
  const apiKey = process.env[credVar] ?? process.env.FLAGSMITH_API_KEY;
  const repoPath = extractRepoArg(argv);

  const deps: CommandDependencies = {
    flagsmith:
      overrides.flagsmith ??
      new FlagsmithCli({
        apiUrl,
        ...(apiKey ? { apiKey } : {}),
        ...(process.env.FLAGSMITH_ORGANISATION
          ? { organisation: process.env.FLAGSMITH_ORGANISATION }
          : {}),
        ...(process.env.FLAGSMITH_PROJECT
          ? { project: process.env.FLAGSMITH_PROJECT }
          : {}),
        ...(process.env.FLAGSMITH_ENVIRONMENT
          ? { environment: process.env.FLAGSMITH_ENVIRONMENT }
          : {}),
      }),
    repo: overrides.repo ?? new GitRepo(repoPath),
    apiUrl,
    ...(overrides.organisationId ? { organisationId: overrides.organisationId } : {}),
    ...(overrides.projectId ? { projectId: overrides.projectId } : {}),
    ...(overrides.writeStdout ? { writeStdout: overrides.writeStdout } : {}),
    ...(overrides.writeFile ? { writeFile: overrides.writeFile } : {}),
    ...(overrides.readFile ? { readFile: overrides.readFile } : {}),
  };

  try {
    return await runMain(argv, deps);
  } catch (err) {
    const msg = redactSecrets(err instanceof Error ? err.message : String(err));
    process.stderr.write(`${msg}\n`);
    process.exitCode = 20;
    return {
      ok: false,
      command: "flaggrad",
      exitCode: 20,
      error: { code: "INTERNAL_ERROR", message: msg },
    };
  }
}

const isDirectRun =
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href;
if (isDirectRun) {
  runBin();
}
