import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import type { RepoGateway, SourceFileInput } from "./types.js";

const execFileAsync = promisify(execFile);

const IGNORED_DIRS = new Set([
  ".git",
  ".flaggrad",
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

  private async resolveInsideRootSafe(relPath: string): Promise<string> {
    const resolved = this.resolveInsideRoot(relPath);
    let realRoot: string;
    try {
      realRoot = await fs.promises.realpath(this.absRoot);
    } catch {
      realRoot = this.absRoot;
    }

    const relative = path.relative(this.absRoot, resolved);
    const segments = relative.split(path.sep).filter(Boolean);
    let cur = this.absRoot;
    let lastExisting = this.absRoot;

    for (const seg of segments) {
      cur = path.join(cur, seg);
      try {
        const st = await fs.promises.lstat(cur);
        if (st.isSymbolicLink()) {
          throw new PathTraversalError(relPath);
        }
        lastExisting = cur;
      } catch (err) {
        if (err instanceof PathTraversalError) throw err;
        const e = err as NodeJS.ErrnoException;
        if (e.code === "ENOENT") {
          break;
        }
        throw err;
      }
    }

    try {
      const realAnchor = await fs.promises.realpath(lastExisting);
      if (
        realAnchor !== realRoot &&
        !realAnchor.startsWith(`${realRoot}${path.sep}`)
      ) {
        throw new PathTraversalError(relPath);
      }
    } catch (err) {
      if (err instanceof PathTraversalError) throw err;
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

  async isDirty(ignoredPaths?: string[]): Promise<boolean> {
    const out = await this.git([
      "status",
      "--porcelain",
      "--untracked-files=all",
      "-z",
    ]);
    if (!out) return false;
    const ignoredSet = new Set(
      (ignoredPaths ?? []).map((p) => p.replace(/\\/g, "/").replace(/^\.\//, "")),
    );
    const entries = out.split("\0").filter((e) => e.length > 0);
    let skipNext = false;
    for (const entry of entries) {
      if (skipNext) {
        skipNext = false;
        continue;
      }
      const status = entry.slice(0, 2);
      if (status.startsWith("R") || status.startsWith("C")) {
        skipNext = true;
      }
      const rel = entry.slice(3).replace(/\\/g, "/");
      if (status === "??") {
        if (rel === ".flaggrad" || rel.startsWith(".flaggrad/")) continue;
        if (ignoredSet.has(rel)) continue;
      }
      return true;
    }
    return false;
  }

  async listWorkingTreeFiles(): Promise<SourceFileInput[]> {
    const out: SourceFileInput[] = [];
    const walk = async (dir: string): Promise<void> => {
      const entries = await fs.promises.readdir(dir, { withFileTypes: true });
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        if (IGNORED_DIRS.has(entry.name) || entry.isSymbolicLink()) continue;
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
    const target = await this.resolveInsideRootSafe(relPath);
    return fs.promises.readFile(target, "utf8");
  }

  async writeFilesAtomic(
    writes: Array<{ path: string; content: string }>,
  ): Promise<void> {
    // Validate ALL paths and reject symlinks before touching disk (SEC-3)
    const resolvedTargets = await Promise.all(
      writes.map(async (w) => ({
        rel: w.path,
        abs: await this.resolveInsideRootSafe(w.path),
        content: w.content,
      })),
    );

    // Snapshot original contents & modes for multi-file rollback (PLN-9)
    const snapshots = new Map<string, { content: string; mode: number } | null>();
    for (const target of resolvedTargets) {
      if (snapshots.has(target.abs)) continue;
      try {
        const st = await fs.promises.lstat(target.abs);
        if (st.isSymbolicLink()) {
          throw new PathTraversalError(target.rel);
        }
        const content = await fs.promises.readFile(target.abs, "utf8");
        snapshots.set(target.abs, { content, mode: st.mode & 0o7777 });
      } catch (err) {
        if (err instanceof PathTraversalError) throw err;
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
        const orig = snapshots.get(target.abs);
        if (orig) {
          await fs.promises.chmod(currentTmp, orig.mode);
        }
        await fs.promises.rename(currentTmp, target.abs);
        currentTmp = null;
        modified.push(target.abs);
      }
    } catch (writeErr) {
      if (currentTmp) {
        await fs.promises.rm(currentTmp, { force: true }).catch(() => {});
      }
      // Roll back every previously modified file to its exact original content and mode
      for (const absPath of modified.reverse()) {
        const orig = snapshots.get(absPath);
        try {
          if (orig === null || orig === undefined) {
            await fs.promises.rm(absPath, { force: true });
          } else {
            const rollbackTmp = `${absPath}.flaggrad-rb-${process.pid}`;
            await fs.promises.writeFile(rollbackTmp, orig.content, "utf8");
            await fs.promises.chmod(rollbackTmp, orig.mode);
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
