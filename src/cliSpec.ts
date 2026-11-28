export type ParsedCommand =
  | {
      command: "doctor";
      environment?: string;
      repo?: string;
      json: boolean;
    }
  | {
      command: "experiment inspect";
      experimentId: string;
      environment: string;
      json: boolean;
    }
  | {
      command: "experiment snapshot";
      experimentId: string;
      environment: string;
      out?: string;
      repo?: string;
      json: boolean;
    }
  | {
      command: "candidates";
      environment: string;
      all: boolean;
      workspace?: string;
      repo?: string;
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
      snapshot?: string;
      out?: string;
      ttl?: number;
      dryRun: boolean;
      includeDiff: boolean;
      repo?: string;
      json: boolean;
    }
  | {
      command: "plan apply";
      planFile: string;
      approve: string;
      verify?: string;
      verifyTimeout?: number;
      repo?: string;
      json: boolean;
    }
  | {
      command: "plan report";
      planFile: string;
      htmlOut: string;
      repo?: string;
      json: boolean;
    }
  | {
      command: "archive";
      flag: string;
      ref: string;
      confirmDeployed: boolean;
      dryRun: boolean;
      workspace?: string;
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
          throw new CliUsageError(`Flag ${flag} requires a value`, commandName);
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

function parsePositiveNum(raw: string | undefined, flag: string, cmd: string): number | undefined {
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) {
    throw new CliUsageError(`${flag} must be a positive number`, cmd);
  }
  return n;
}

export function parseCliArgs(argv: string[]): ParsedCommand {
  if (argv.length === 0) {
    throw new CliUsageError(
      "Usage: flaggrad <doctor | experiment inspect|snapshot | candidates | graduate | plan apply|report | archive> ...",
    );
  }

  const [first, second, ...rest] = argv;

  if (first === "doctor") {
    const cmd = "doctor";
    const tokens = second !== undefined ? [second, ...rest] : [];
    const { positionals, values, booleans } = scanFlags(
      tokens,
      new Set(["--environment", "--repo"]),
      new Set(["--json"]),
      cmd,
    );
    if (positionals.length !== 0) {
      throw new CliUsageError("Usage: flaggrad doctor [--environment <key>] [--repo <path>] [--json]", cmd);
    }
    const env = values.get("--environment");
    const repo = values.get("--repo");
    return {
      command: cmd,
      ...(env !== undefined ? { environment: env } : {}),
      ...(repo !== undefined ? { repo } : {}),
      json: booleans.has("--json"),
    };
  }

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

  if (first === "experiment" && second === "snapshot") {
    const cmd = "experiment snapshot";
    const { positionals, values, booleans } = scanFlags(
      rest,
      new Set(["--environment", "--out", "--repo"]),
      new Set(["--json"]),
      cmd,
    );
    if (positionals.length !== 1) {
      throw new CliUsageError(
        "Usage: flaggrad experiment snapshot <experimentId> --environment <key> [--out <file>] [--repo <path>] [--json]",
        cmd,
      );
    }
    const out = values.get("--out");
    const repo = values.get("--repo");
    return {
      command: cmd,
      experimentId: positionals[0]!,
      environment: requireVal(values, "--environment", cmd),
      ...(out !== undefined ? { out } : {}),
      ...(repo !== undefined ? { repo } : {}),
      json: booleans.has("--json"),
    };
  }

  if (first === "candidates") {
    const cmd = "candidates";
    const tokens = second !== undefined ? [second, ...rest] : [];
    const { positionals, values, booleans } = scanFlags(
      tokens,
      new Set(["--environment", "--workspace", "--repo"]),
      new Set(["--all", "--json"]),
      cmd,
    );
    if (positionals.length !== 0) {
      throw new CliUsageError(
        "Usage: flaggrad candidates --environment <key> [--all] [--workspace <manifest>] [--repo <path>] [--json]",
        cmd,
      );
    }
    const workspace = values.get("--workspace");
    const repo = values.get("--repo");
    return {
      command: cmd,
      environment: requireVal(values, "--environment", cmd),
      all: booleans.has("--all"),
      ...(workspace !== undefined ? { workspace } : {}),
      ...(repo !== undefined ? { repo } : {}),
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
        "--snapshot",
        "--out",
        "--ttl",
        "--repo",
      ]),
      new Set(["--dry-run", "--include-diff", "--json"]),
      cmd,
    );
    if (positionals.length !== 1) {
      throw new CliUsageError(
        "Usage: flaggrad graduate <flag> --experiment <id> --environment <key> --winner <on|off|control|rollout|VARIANT_KEY> ...",
        cmd,
      );
    }
    const envsRaw = values.get("--environments");
    const ackRaw = values.get("--ack");
    const snapshot = values.get("--snapshot");
    const out = values.get("--out");
    const ttl = parsePositiveNum(values.get("--ttl"), "--ttl", cmd);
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
      ...(snapshot !== undefined ? { snapshot } : {}),
      ...(out !== undefined ? { out } : {}),
      ...(ttl !== undefined ? { ttl } : {}),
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
      new Set(["--approve", "--verify", "--verify-timeout", "--repo"]),
      new Set(["--json"]),
      cmd,
    );
    if (positionals.length !== 1) {
      throw new CliUsageError(
        'Usage: flaggrad plan apply <plan.json> --approve <token> [--verify "<cmd>"] [--verify-timeout <s>] [--repo <path>] [--json]',
        cmd,
      );
    }
    const verify = values.get("--verify");
    const verifyTimeout = parsePositiveNum(
      values.get("--verify-timeout"),
      "--verify-timeout",
      cmd,
    );
    const repo = values.get("--repo");
    return {
      command: cmd,
      planFile: positionals[0]!,
      approve: requireVal(values, "--approve", cmd),
      ...(verify !== undefined ? { verify } : {}),
      ...(verifyTimeout !== undefined ? { verifyTimeout } : {}),
      ...(repo !== undefined ? { repo } : {}),
      json: booleans.has("--json"),
    };
  }

  if (first === "plan" && second === "report") {
    const cmd = "plan report";
    const { positionals, values, booleans } = scanFlags(
      rest,
      new Set(["--html", "--repo"]),
      new Set(["--json"]),
      cmd,
    );
    if (positionals.length !== 1) {
      throw new CliUsageError(
        "Usage: flaggrad plan report <plan.json> --html <out.html> [--repo <path>] [--json]",
        cmd,
      );
    }
    const repo = values.get("--repo");
    return {
      command: cmd,
      planFile: positionals[0]!,
      htmlOut: requireVal(values, "--html", cmd),
      ...(repo !== undefined ? { repo } : {}),
      json: booleans.has("--json"),
    };
  }

  if (first === "archive") {
    const cmd = "archive";
    const tokens = second !== undefined ? [second, ...rest] : [];
    const { positionals, values, booleans } = scanFlags(
      tokens,
      new Set(["--ref", "--workspace", "--repo"]),
      new Set(["--confirm-deployed", "--dry-run", "--json"]),
      cmd,
    );
    if (positionals.length !== 1) {
      throw new CliUsageError(
        "Usage: flaggrad archive <flag> --ref <ref> [--confirm-deployed] [--dry-run] [--workspace <manifest>] [--repo <path>] [--json]",
        cmd,
      );
    }
    const workspace = values.get("--workspace");
    const repo = values.get("--repo");
    return {
      command: cmd,
      flag: positionals[0]!,
      ref: requireVal(values, "--ref", cmd),
      confirmDeployed: booleans.has("--confirm-deployed"),
      dryRun: booleans.has("--dry-run"),
      ...(workspace !== undefined ? { workspace } : {}),
      ...(repo !== undefined ? { repo } : {}),
      json: booleans.has("--json"),
    };
  }

  throw new CliUsageError(
    `Unknown command: ${[first, second].filter(Boolean).join(" ")}`,
  );
}
