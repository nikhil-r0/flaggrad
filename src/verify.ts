import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { CliUsageError } from "./cliSpec.js";
import { redactSecrets } from "./flagsmith/runner.js";

const execFileAsync = promisify(execFile);

const SHELL_OPERATOR_RE = /&&|\|\||[;|><`]|\$\(/;

/**
 * Parses a `--verify "<cmd>"` string into an argv array without spawning a shell.
 * Rejects shell operators (`&&`, `||`, `;`, `|`, `>`, `<`, backticks, `$(`) per VER-2.
 */
export function parseVerifyCommand(command: string): string[] {
  const trimmed = command.trim();
  if (!trimmed) {
    throw new CliUsageError("Verification command must not be empty", "plan apply");
  }
  if (SHELL_OPERATOR_RE.test(trimmed)) {
    throw new CliUsageError(
      "Verification command must not contain shell operators (&&, ||, |, ;, >, <, backticks); wrap complex commands in an npm script.",
      "plan apply",
    );
  }

  const args: string[] = [];
  let cur = "";
  let quote: "'" | '"' | null = null;
  let inToken = false;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i]!;
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else if (ch === "\\" && quote === '"' && i + 1 < trimmed.length) {
        cur += trimmed[++i]!;
      } else {
        cur += ch;
      }
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      inToken = true;
    } else if (/\s/.test(ch)) {
      if (inToken) {
        args.push(cur);
        cur = "";
        inToken = false;
      }
    } else {
      cur += ch;
      inToken = true;
    }
  }

  if (quote) {
    throw new CliUsageError("Unterminated quote in --verify command", "plan apply");
  }
  if (inToken) args.push(cur);
  if (args.length === 0) {
    throw new CliUsageError("Verification command has no executable", "plan apply");
  }
  return args;
}

/**
 * Strips `FLAGSMITH_*` and any `*KEY* | *TOKEN* | *SECRET* | *PASSWORD*` variables
 * before launching the verification command (`VER-2`).
 */
export function buildSanitizedVerifyEnv(
  sourceEnv: Record<string, string | undefined> = process.env,
): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(sourceEnv)) {
    if (v === undefined) continue;
    if (/^FLAGSMITH_/i.test(k)) continue;
    if (/(KEY|TOKEN|SECRET|PASSWORD)/i.test(k)) continue;
    clean[k] = v;
  }
  return clean;
}

export interface VerifyRunResult {
  passed: boolean;
  exitCode: number | null;
  timedOut: boolean;
  outputTail: string[];
}

export async function runVerifyCommand(
  command: string,
  options: {
    cwd: string;
    timeoutSeconds?: number;
    env?: Record<string, string | undefined>;
  },
): Promise<VerifyRunResult> {
  const argv = parseVerifyCommand(command);
  const timeoutMs = (options.timeoutSeconds ?? 600) * 1000;
  const sanitizedEnv = buildSanitizedVerifyEnv(options.env ?? process.env);

  try {
    const { stdout, stderr } = await execFileAsync(argv[0]!, argv.slice(1), {
      cwd: options.cwd,
      env: sanitizedEnv,
      timeout: timeoutMs,
      maxBuffer: 10 * 1024 * 1024,
    });
    const combined = redactSecrets(`${stdout ?? ""}\n${stderr ?? ""}`.trim());
    const lines = combined ? combined.split(/\r?\n/).slice(-40) : [];
    return { passed: true, exitCode: 0, timedOut: false, outputTail: lines };
  } catch (err) {
    const e = err as Error & {
      code?: string | number;
      killed?: boolean;
      stdout?: string;
      stderr?: string;
    };
    const timedOut = Boolean(e.killed || e.code === "ETIMEDOUT");
    const raw = `${e.stdout ?? ""}\n${e.stderr ?? ""}\n${e.message ?? ""}`.trim();
    const cleaned = redactSecrets(raw);
    const lines = cleaned ? cleaned.split(/\r?\n/).filter(Boolean).slice(-40) : [];
    const exitCode = typeof e.code === "number" ? e.code : 1;
    return {
      passed: false,
      exitCode,
      timedOut,
      outputTail: lines,
    };
  }
}
