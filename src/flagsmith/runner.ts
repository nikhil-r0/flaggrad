import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type FlagsmithErrorCode =
  | "CLI_NOT_FOUND"
  | "CLI_TOO_OLD"
  | "AUTH"
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "BAD_OUTPUT"
  | "API_ERROR"
  | "INVALID_INPUT";

export class FlagsmithAdapterError extends Error {
  constructor(
    public readonly code: FlagsmithErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "FlagsmithAdapterError";
  }
}

export interface RunnerOptions {
  apiUrl?: string;
  apiKey?: string;
  organisation?: string;
  project?: string;
  environment?: string;
  timeoutMs?: number;
}

const FEATURE_NAME_RE = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,149}$/;
const DEFAULT_API_URL = "https://api.flagsmith.com";

export function resolveCredentialEnvVar(apiUrl: string): string {
  const parsed = new URL(apiUrl || DEFAULT_API_URL);
  if (parsed.hostname === "api.flagsmith.com" && (parsed.port === "" || parsed.port === "443")) {
    return "FLAGSMITH_API_KEY";
  }
  const normalizedHost = parsed.host.replace(/[^A-Za-z0-9]/g, "_");
  return `FLAGSMITH_API_KEY_${normalizedHost}`;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function redactSecrets(text: string, extraSecrets: string[] = []): string {
  let out = text;

  const secretsToScrub = new Set<string>();
  for (const s of extraSecrets) {
    if (s && s.length >= 4) secretsToScrub.add(s);
  }
  for (const [k, v] of Object.entries(process.env)) {
    if (v && v.length >= 4 && /(KEY|TOKEN|SECRET|PASSWORD)/i.test(k)) {
      secretsToScrub.add(v);
    }
  }

  for (const secret of secretsToScrub) {
    out = out.replace(new RegExp(escapeRegex(secret), "g"), "[REDACTED]");
  }

  // Scrub common HTTP auth header patterns and FLAGSMITH_API_KEY* env assignments
  out = out.replace(
    /\b(Api-Key|Token|Bearer)\s+[A-Za-z0-9._\-+=]+/gi,
    "$1 [REDACTED]",
  );
  out = out.replace(
    /\b(FLAGSMITH_API_KEY[A-Za-z0-9_]*)=([^\s"'`]+)/g,
    "$1=[REDACTED]",
  );

  return out;
}

export function validateFeatureName(name: string): void {
  if (!name || name.includes("..") || !FEATURE_NAME_RE.test(name)) {
    throw new FlagsmithAdapterError(
      "INVALID_INPUT",
      `Invalid Flagsmith feature name: ${JSON.stringify(name)}`,
    );
  }
}

export function validateApiPath(apiPath: string): void {
  if (
    !apiPath ||
    apiPath.startsWith("-") ||
    apiPath.includes("..") ||
    apiPath.includes("://") ||
    /[\s\0]/.test(apiPath) ||
    !/^[A-Za-z0-9_]/.test(apiPath)
  ) {
    throw new FlagsmithAdapterError(
      "INVALID_INPUT",
      `Invalid Flagsmith API path: ${JSON.stringify(apiPath)}`,
    );
  }
}

export function assertCliVersionSupported(versionOutput: string): void {
  const match = versionOutput.match(/\bv?(\d+)\.(\d+)(?:\.\d+)?/);
  if (!match?.[1]) {
    throw new FlagsmithAdapterError(
      "CLI_TOO_OLD",
      `Unable to parse Flagsmith CLI version from: ${versionOutput.trim()}`,
    );
  }
  const major = Number.parseInt(match[1], 10);
  if (major < 2) {
    throw new FlagsmithAdapterError(
      "CLI_TOO_OLD",
      `Flagsmith CLI v2+ is required (found ${versionOutput.trim()})`,
    );
  }
}

export function mapCliFailure(
  stderr: string,
  exitCode: number | null,
  errCode?: string,
  extraSecrets: string[] = [],
): FlagsmithAdapterError {
  const clean = redactSecrets(stderr || "", extraSecrets).trim();

  if (errCode === "ENOENT") {
    return new FlagsmithAdapterError(
      "CLI_NOT_FOUND",
      "Official `flagsmith` CLI binary not found on PATH.",
    );
  }
  if (errCode === "ETIMEDOUT" || /\btimed?\s*out\b/i.test(clean)) {
    return new FlagsmithAdapterError(
      "TIMEOUT",
      clean || "Flagsmith CLI request timed out.",
    );
  }
  if (
    /\b(401|403)\b|unauthori[sz]ed|forbidden|not logged in|FLAGSMITH_API_KEY/i.test(
      clean,
    )
  ) {
    return new FlagsmithAdapterError(
      "AUTH",
      clean || "Flagsmith authentication failed.",
    );
  }
  if (/\b429\b|rate[- ]limit|throttl/i.test(clean)) {
    return new FlagsmithAdapterError(
      "RATE_LIMITED",
      clean || "Flagsmith API rate limit exceeded.",
    );
  }
  if (/invalid json|unexpected token/i.test(clean)) {
    return new FlagsmithAdapterError(
      "BAD_OUTPUT",
      clean || "Flagsmith CLI returned invalid JSON.",
    );
  }

  return new FlagsmithAdapterError(
    "API_ERROR",
    clean || `Flagsmith CLI failed with exit code ${exitCode ?? "unknown"}.`,
  );
}

export async function runFlagsmithCli(
  args: string[],
  options: RunnerOptions = {},
): Promise<string> {
  const apiUrl = options.apiUrl ?? process.env.FLAGSMITH_API_URL ?? DEFAULT_API_URL;
  const envVarName = resolveCredentialEnvVar(apiUrl);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    FLAGSMITH_NO_INPUT: "1",
    FLAGSMITH_API_URL: apiUrl,
  };

  if (options.apiKey) {
    env[envVarName] = options.apiKey;
  }
  if (options.organisation) env.FLAGSMITH_ORGANISATION = options.organisation;
  if (options.project) env.FLAGSMITH_PROJECT = options.project;
  if (options.environment) env.FLAGSMITH_ENVIRONMENT = options.environment;

  const extraSecrets = options.apiKey ? [options.apiKey] : [];

  try {
    const { stdout } = await execFileAsync("flagsmith", args, {
      env,
      timeout: options.timeoutMs ?? 20_000,
      maxBuffer: 10 * 1024 * 1024,
    });
    return stdout;
  } catch (err) {
    const e = err as {
      code?: string;
      status?: number | null;
      stderr?: string;
      message?: string;
      killed?: boolean;
    };
    const errCode = e.killed ? "ETIMEDOUT" : e.code;
    throw mapCliFailure(
      e.stderr || e.message || "",
      typeof e.status === "number" ? e.status : null,
      errCode,
      extraSecrets,
    );
  }
}
