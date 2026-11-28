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

export function resolveCredentialEnvVar(apiUrl: string): string {
  throw new Error(`Not implemented: resolveCredentialEnvVar(${apiUrl})`);
}

export function redactSecrets(text: string, extraSecrets: string[] = []): string {
  throw new Error(`Not implemented: redactSecrets(${text.length}, ${extraSecrets.length})`);
}

export function validateFeatureName(name: string): void {
  throw new Error(`Not implemented: validateFeatureName(${name})`);
}

export function validateApiPath(apiPath: string): void {
  throw new Error(`Not implemented: validateApiPath(${apiPath})`);
}

export function assertCliVersionSupported(_versionOutput: string): void {
  throw new Error("Not implemented: assertCliVersionSupported");
}

export function mapCliFailure(
  _stderr: string,
  _exitCode: number | null,
  _errCode?: string,
): FlagsmithAdapterError {
  throw new Error("Not implemented: mapCliFailure");
}

export async function runFlagsmithCli(
  _args: string[],
  _options?: RunnerOptions,
): Promise<string> {
  throw new Error("Not implemented: runFlagsmithCli");
}
