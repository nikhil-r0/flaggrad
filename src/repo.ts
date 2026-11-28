import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import type { RepoGateway, SourceFileInput } from "./types.js";

const execFileAsync = promisify(execFile);

const IGNORED_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "coverage",
]);

export class PathTraversalError extends Error {
  constructor(targetPath: string) {
    super(`Path escapes repository root: ${targetPath}`);
    this.name = "PathTraversalError";
  }
}

export class GitRepo implements RepoGateway {
  private readonly absRoot: string;

  constructor(private readonly rootDir: string) {
    this.absRoot = path.resolve(rootDir);
  }

  get root(): string {
    return this.absRoot;
  }

  private resolveInsideRoot(relPath: string): string {
    if (!relPath || relPath.includes("\0") || path.isAbsolute(relPath)) {
      throw new PathTraversalError(relPath);
    }
    const resolved = path.resolve(this.absRoot, relPath);
    const relative = path.relative(this.absRoot, resolved);
    if (
      !relative ||
      relative.startsWith("..") ||
      path.isAbsolute(relative)
    ) {
      throw new PathTraversalError(relPath);
    }
    return resolved;
  }

  private async git(args: string[]): Promise<string> {
    const { stdout } = await execFileAsync("git", args, {
      cwd: this.absRoot,
      maxBuffer: 20 * 1024 * 1024,
    });
    return stdout;
  }

  async getHeadCommit(): Promise<string> {
    const out = await this.git(["rev-parse", "HEAD"]);
    return out.trim();
  }

  async isDirty(): Promise<boolean> {
    const out = await this.git(["status", "--porcelain"]);
    return out.trim().length > 0;
  }

  async listWorkingTreeFiles(): Promise<SourceFileInput[]> {
    const out: SourceFileInput[] = [];
    const walk = async (dir: string): Promise<void> => {
      const entries = await fs.promises.readdir(dir, { withFileTypes: true });
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(full);
        } else if (entry.isFile()) {
          const rel = path.relative(this.absRoot, full).replace(/\\/g, "/");
          const buf = await fs.promises.readFile(full);
          if (buf.includes(0)) continue; // skip binary files
          out.push({ path: rel, content: buf.toString("utf8") });
        }
      }
    };
    await walk(this.absRoot);
    return out;
  }

  async listRefFiles(
    ref: string,
  ): Promise<{ commit: string; files: SourceFileInput[] }> {
    if (!ref || ref.startsWith("-") || /[\s\0]/.test(ref)) {
      throw new Error(`Invalid git ref: ${ref}`);
    }
    if (!fs.existsSync(this.absRoot)) {
      throw new Error(`Repository not found: ${this.absRoot}`);
    }
    const commit = (
      await this.git(["rev-parse", "--verify", `${ref}^{commit}`])
    ).trim();
    const listRaw = await this.git(["ls-tree", "-r", "-z", "--name-only", commit]);
    const relPaths = listRaw
      .split("\0")
      .filter((p) => p.length > 0)
      .filter((p) => !p.split("/").some((seg) => IGNORED_DIRS.has(seg)))
      .sort();

    const files: SourceFileInput[] = [];
    for (const rel of relPaths) {
      const { stdout } = await execFileAsync(
        "git",
        ["show", `${commit}:${rel}`],
        {
          cwd: this.absRoot,
          encoding: "buffer",
          maxBuffer: 10 * 1024 * 1024,
        },
      );
      if (stdout.includes(0)) continue;
      files.push({ path: rel, content: stdout.toString("utf8") });
    }
    return { commit, files };
  }

  async readFile(relPath: string): Promise<string> {
    const target = this.resolveInsideRoot(relPath);
    return fs.promises.readFile(target, "utf8");
  }

  async writeFilesAtomic(
    writes: Array<{ path: string; content: string }>,
  ): Promise<void> {
    // Validate ALL paths before touching disk (SEC-3)
    const resolvedTargets = writes.map((w) => ({
      rel: w.path,
      abs: this.resolveInsideRoot(w.path),
      content: w.content,
    }));

    // Snapshot original contents for multi-file rollback (PLN-9)
    const snapshots = new Map<string, string | null>();
    for (const target of resolvedTargets) {
      if (snapshots.has(target.abs)) continue;
      try {
        snapshots.set(target.abs, await fs.promises.readFile(target.abs, "utf8"));
      } catch (err) {
        const e = err as NodeJS.ErrnoException;
        if (e.code === "ENOENT") snapshots.set(target.abs, null);
        else throw err;
      }
    }

    const modified: string[] = [];
    let currentTmp: string | null = null;
    try {
      for (let i = 0; i < resolvedTargets.length; i++) {
        const target = resolvedTargets[i]!;
        await fs.promises.mkdir(path.dirname(target.abs), { recursive: true });
        currentTmp = `${target.abs}.flaggrad-tmp-${process.pid}-${i}`;
        await fs.promises.writeFile(currentTmp, target.content, "utf8");
        await fs.promises.rename(currentTmp, target.abs);
        currentTmp = null;
        modified.push(target.abs);
      }
    } catch (writeErr) {
      if (currentTmp) {
        await fs.promises.rm(currentTmp, { force: true }).catch(() => {});
      }
      // Roll back every previously modified file to its exact original state
      for (const absPath of modified.reverse()) {
        const orig = snapshots.get(absPath);
        try {
          if (orig === null || orig === undefined) {
            await fs.promises.rm(absPath, { force: true });
          } else {
            const rollbackTmp = `${absPath}.flaggrad-rb-${process.pid}`;
            await fs.promises.writeFile(rollbackTmp, orig, "utf8");
            await fs.promises.rename(rollbackTmp, absPath);
          }
        } catch {
          // Best-effort rollback for remaining files
        }
      }
      throw writeErr;
    }
  }
}
