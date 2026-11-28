import type { RepoGateway, SourceFileInput } from "./types.js";

export class PathTraversalError extends Error {
  constructor(path: string) {
    super(`Path escapes repository root: ${path}`);
    this.name = "PathTraversalError";
  }
}

export class GitRepo implements RepoGateway {
  constructor(private readonly rootDir: string) {}

  get root(): string {
    return this.rootDir;
  }

  async getHeadCommit(): Promise<string> {
    throw new Error("Not implemented: GitRepo.getHeadCommit");
  }

  async isDirty(): Promise<boolean> {
    throw new Error("Not implemented: GitRepo.isDirty");
  }

  async listWorkingTreeFiles(): Promise<SourceFileInput[]> {
    throw new Error("Not implemented: GitRepo.listWorkingTreeFiles");
  }

  async listRefFiles(
    _ref: string,
  ): Promise<{ commit: string; files: SourceFileInput[] }> {
    throw new Error("Not implemented: GitRepo.listRefFiles");
  }

  async readFile(_relPath: string): Promise<string> {
    throw new Error("Not implemented: GitRepo.readFile");
  }

  async writeFilesAtomic(
    _writes: Array<{ path: string; content: string }>,
  ): Promise<void> {
    throw new Error("Not implemented: GitRepo.writeFilesAtomic");
  }
}
