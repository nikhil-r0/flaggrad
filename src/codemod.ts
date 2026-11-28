import type { CodemodResult, Winner } from "./types.js";

export interface CodemodInput {
  file: string;
  content: string;
  flagKey: string;
  winner: Winner;
  methods?: {
    boolean?: string[];
    value?: string[];
  };
  receivers?: string[];
}

export function applyCodemod(_input: CodemodInput): CodemodResult {
  throw new Error("Not implemented: applyCodemod");
}
