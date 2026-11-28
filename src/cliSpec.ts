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
  constructor(message: string) {
    super(message);
    this.name = "CliUsageError";
  }
}

export function parseCliArgs(_argv: string[]): ParsedCommand {
  throw new Error("Not implemented: parseCliArgs");
}
