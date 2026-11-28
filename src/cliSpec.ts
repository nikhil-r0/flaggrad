export type ParsedCommand =
  | {
      command: "experiment inspect";
      experimentId: string;
      environment: string;
      json: boolean;
    }
  | {
      command: "graduate";
      flag: string;
      experimentId: string;
      environment: string;
      winner: string;
      environments?: string[];
      ack?: string[];
      out?: string;
      dryRun: boolean;
      includeDiff: boolean;
      repo?: string;
      json: boolean;
    }
  | {
      command: "plan apply";
      planFile: string;
      approve: string;
      repo?: string;
      json: boolean;
    }
  | {
      command: "archive";
      flag: string;
      ref: string;
      confirmDeployed: boolean;
      dryRun: boolean;
      repo?: string;
      json: boolean;
    };

export class CliUsageError extends Error {
  readonly exitCode = 2;
  constructor(
    message: string,
    public readonly commandName: string = "flaggrad",
  ) {
    super(message);
    this.name = "CliUsageError";
  }
}

interface FlagScanResult {
  positionals: string[];
  values: Map<string, string>;
  booleans: Set<string>;
}

function scanFlags(
  tokens: string[],
  valueFlags: Set<string>,
  booleanFlags: Set<string>,
  commandName: string,
): FlagScanResult {
  const positionals: string[] = [];
  const values = new Map<string, string>();
  const booleans = new Set<string>();

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!;
    if (tok.startsWith("-")) {
      let flag = tok;
      let inlineVal: string | undefined;
      const eq = tok.indexOf("=");
      if (eq !== -1) {
        flag = tok.slice(0, eq);
        inlineVal = tok.slice(eq + 1);
      }

      if (booleanFlags.has(flag)) {
        if (inlineVal !== undefined) {
          throw new CliUsageError(
            `Boolean flag ${flag} does not accept a value`,
            commandName,
          );
        }
        booleans.add(flag);
      } else if (valueFlags.has(flag)) {
        const val = inlineVal ?? tokens[++i];
        if (val === undefined || val.startsWith("--")) {
          throw new CliUsageError(
            `Flag ${flag} requires a value`,
            commandName,
          );
        }
        values.set(flag, val);
      } else {
        throw new CliUsageError(`Unknown flag: ${flag}`, commandName);
      }
    } else {
      positionals.push(tok);
    }
  }

  return { positionals, values, booleans };
}

function requireVal(map: Map<string, string>, flag: string, cmd: string): string {
  const v = map.get(flag);
  if (!v) throw new CliUsageError(`Missing required flag ${flag}`, cmd);
  return v;
}

export function parseCliArgs(argv: string[]): ParsedCommand {
  if (argv.length === 0) {
    throw new CliUsageError(
      "Usage: flaggrad <experiment inspect | graduate | plan apply | archive> ...",
    );
  }

  const [first, second, ...rest] = argv;

  if (first === "experiment" && second === "inspect") {
    const cmd = "experiment inspect";
    const { positionals, values, booleans } = scanFlags(
      rest,
      new Set(["--environment"]),
      new Set(["--json"]),
      cmd,
    );
    if (positionals.length !== 1) {
      throw new CliUsageError(
        "Usage: flaggrad experiment inspect <experimentId> --environment <key> [--json]",
        cmd,
      );
    }
    return {
      command: cmd,
      experimentId: positionals[0]!,
      environment: requireVal(values, "--environment", cmd),
      json: booleans.has("--json"),
    };
  }

  if (first === "graduate") {
    const cmd = "graduate";
    const tokens = second !== undefined ? [second, ...rest] : [];
    const { positionals, values, booleans } = scanFlags(
      tokens,
      new Set([
        "--experiment",
        "--environment",
        "--winner",
        "--environments",
        "--ack",
        "--out",
        "--repo",
      ]),
      new Set(["--dry-run", "--include-diff", "--json"]),
      cmd,
    );
    if (positionals.length !== 1) {
      throw new CliUsageError(
        "Usage: flaggrad graduate <flag> --experiment <id> --environment <key> --winner <on|off|control|VARIANT_KEY> ...",
        cmd,
      );
    }
    const envsRaw = values.get("--environments");
    const ackRaw = values.get("--ack");
    const out = values.get("--out");
    const repo = values.get("--repo");
    return {
      command: cmd,
      flag: positionals[0]!,
      experimentId: requireVal(values, "--experiment", cmd),
      environment: requireVal(values, "--environment", cmd),
      winner: requireVal(values, "--winner", cmd),
      ...(envsRaw !== undefined
        ? { environments: envsRaw.split(",").map((s) => s.trim()).filter(Boolean) }
        : {}),
      ...(ackRaw !== undefined
        ? { ack: ackRaw.split(",").map((s) => s.trim()).filter(Boolean) }
        : {}),
      ...(out !== undefined ? { out } : {}),
      dryRun: booleans.has("--dry-run"),
      includeDiff: booleans.has("--include-diff"),
      ...(repo !== undefined ? { repo } : {}),
      json: booleans.has("--json"),
    };
  }

  if (first === "plan" && second === "apply") {
    const cmd = "plan apply";
    const { positionals, values, booleans } = scanFlags(
      rest,
      new Set(["--approve", "--repo"]),
      new Set(["--json"]),
      cmd,
    );
    if (positionals.length !== 1) {
      throw new CliUsageError(
        "Usage: flaggrad plan apply <plan.json> --approve <token> [--repo <path>] [--json]",
        cmd,
      );
    }
    const repo = values.get("--repo");
    return {
      command: cmd,
      planFile: positionals[0]!,
      approve: requireVal(values, "--approve", cmd),
      ...(repo !== undefined ? { repo } : {}),
      json: booleans.has("--json"),
    };
  }

  if (first === "archive") {
    const cmd = "archive";
    const tokens = second !== undefined ? [second, ...rest] : [];
    const { positionals, values, booleans } = scanFlags(
      tokens,
      new Set(["--ref", "--repo"]),
      new Set(["--confirm-deployed", "--dry-run", "--json"]),
      cmd,
    );
    if (positionals.length !== 1) {
      throw new CliUsageError(
        "Usage: flaggrad archive <flag> --ref <ref> [--confirm-deployed] [--dry-run] [--repo <path>] [--json]",
        cmd,
      );
    }
    const repo = values.get("--repo");
    return {
      command: cmd,
      flag: positionals[0]!,
      ref: requireVal(values, "--ref", cmd),
      confirmDeployed: booleans.has("--confirm-deployed"),
      dryRun: booleans.has("--dry-run"),
      ...(repo !== undefined ? { repo } : {}),
      json: booleans.has("--json"),
    };
  }

  throw new CliUsageError(
    `Unknown command: ${[first, second].filter(Boolean).join(" ")}`,
  );
}
