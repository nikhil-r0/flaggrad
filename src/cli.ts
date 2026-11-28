import type { CommandDependencies } from "./commands.js";
import type { CliEnvelope } from "./types.js";

export async function main(
  _argv: string[],
  _deps?: Partial<CommandDependencies>,
): Promise<CliEnvelope> {
  throw new Error("Not implemented: main");
}
