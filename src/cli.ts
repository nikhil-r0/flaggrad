import { runCliCommand, type CommandDependencies } from "./commands.js";
import type { CliEnvelope } from "./types.js";

export async function main(
  argv: string[],
  deps: CommandDependencies,
): Promise<CliEnvelope> {
  const envelope = await runCliCommand(argv, deps);
  const write = deps.writeStdout ?? ((s: string) => process.stdout.write(s));
  write(JSON.stringify(envelope, null, 2) + "\n");
  process.exitCode = envelope.exitCode;
  return envelope;
}
