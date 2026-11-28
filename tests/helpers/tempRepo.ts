import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface TempRepo {
  dir: string;
  writeFile(relPath: string, content: string): void;
  readFile(relPath: string): string;
  removeFile(relPath: string): void;
  commitAll(message: string): string;
  head(): string;
  git(args: string[]): string;
  cleanup(): void;
}

export function createTempRepo(initialFiles: Record<string, string> = {}): TempRepo {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flaggrad-test-repo-"));

  const runGit = (args: string[]): string =>
    execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();

  runGit(["init", "-b", "main"]);
  runGit(["config", "user.name", "FlagGrad Test"]);
  runGit(["config", "user.email", "flaggrad-test@example.com"]);

  const repo: TempRepo = {
    dir,
    writeFile(relPath: string, content: string) {
      const full = path.join(dir, relPath);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, "utf8");
    },
    readFile(relPath: string): string {
      return fs.readFileSync(path.join(dir, relPath), "utf8");
    },
    removeFile(relPath: string) {
      fs.rmSync(path.join(dir, relPath), { force: true });
    },
    commitAll(message: string): string {
      runGit(["add", "-A"]);
      runGit(["commit", "-m", message, "--allow-empty"]);
      return runGit(["rev-parse", "HEAD"]);
    },
    head(): string {
      return runGit(["rev-parse", "HEAD"]);
    },
    git: runGit,
    cleanup() {
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };

  for (const [file, content] of Object.entries(initialFiles)) {
    repo.writeFile(file, content);
  }
  repo.commitAll("chore: initial test commit");

  return repo;
}
