import type { ScanResult, SourceFileInput } from "./types.js";

export interface ScanOptions {
  flagKey: string;
  methods?: {
    boolean?: string[];
    value?: string[];
  };
  receivers?: string[];
}

export function scanSources(
  _files: SourceFileInput[],
  _options: ScanOptions,
): ScanResult {
  throw new Error("Not implemented: scanSources");
}
