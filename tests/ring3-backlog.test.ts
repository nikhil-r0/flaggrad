import { describe, it } from "vitest";

describe("Ring 3 Gated Backlog Specifications ([P1])", () => {
  it.todo("SCN-15 [P1]: strictReceivers mode flags non-Flagsmith receivers as unverified_receiver");
  it.todo("SCN-16 [P1]: staged alias resolution for destructured SDK methods and same-file wrappers");

  it.todo("WSP-1 [P1]: workspace manifest archive checks every listed repository at its ref");
  it.todo("WSP-2 [P1]: missing or invalid required repository in workspace yields REPOSITORY_UNAVAILABLE");
  it.todo("WSP-3 [P1]: archive/candidates/ci output separates verified workspace repos from unconfigured scope");

  it.todo("CIX-1 [P1]: ci command reports archived flags in code and completed experiment candidates");
  it.todo("CIX-2 [P1]: ci --format github emits escaped workflow commands and exits 17 on --fail-on");
  it.todo("CIX-3 [P1]: reusable GitHub Action wraps ci without mutating Flagsmith");

  it.todo("PRC-1 [P1]: pr create opens branch and PR with decision record without merging or archiving");
  it.todo("PRC-2 [P1]: pr create --dry-run prints branch, title, and body without writing");
  it.todo("PRC-3 [P1]: pr create refuses expired, tampered, or dirty/drifted plan");

  it.todo("LDG-1 [P1]: graduation/apply/verify/archive lifecycle appends hash-chained JSONL entries");
  it.todo("LDG-2 [P1]: ledger verify detects edited, removed, or reordered entries");

  it.todo("OWN-1 [P1]: decision record suggests reviewers from CODEOWNERS and Flagsmith feature owners");

  it.todo("SKL-8 [P1]: skill declares requirements and documents installation steps");
  it.todo("SKL-9 [P1]: scripted skill telemetry prints estimated skill tokens, CLI tokens, call count, and 0 archive calls");
});
