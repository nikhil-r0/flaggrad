import { createHash } from "node:crypto";
import type { GraduationPlan } from "./types.js";

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const k of Object.keys(rec).sort()) {
      sorted[k] = canonicalize(rec[k]);
    }
    return sorted;
  }
  return value;
}

function computePlanHash(planWithoutHash: Omit<GraduationPlan, "planHash">): string {
  return createHash("sha256")
    .update(JSON.stringify(canonicalize(planWithoutHash)), "utf8")
    .digest("hex");
}

export interface RenderReportOptions {
  plan: GraduationPlan;
  diffs?: Array<{ path: string; before: string | null; after: string }>;
}

/**
 * Renders a self-contained, offline, HTML-escaped review report (`RPT-1`–`RPT-4`).
 * Refuses tampered plans before rendering (`RPT-4`).
 */
export function renderPlanHtmlReport(options: RenderReportOptions): string {
  const { plan } = options;
  const { planHash, ...withoutHash } = plan;
  if (!planHash || computePlanHash(withoutHash) !== planHash) {
    throw new Error("PLAN_TAMPERED: planHash mismatch; refusing to render report.");
  }

  const winnerText =
    plan.winner.kind === "boolean"
      ? plan.winner.enabled
        ? "enabled (on)"
        : "disabled (off)"
      : `key=${plan.winner.key}, value=${JSON.stringify(plan.winner.value)}`;

  const reasonsRows =
    plan.reasons.length === 0
      ? `<tr><td colspan="4">None (all machine-verifiable checks passed)</td></tr>`
      : plan.reasons
          .map(
            (r) =>
              `<tr><td><code>${escapeHtml(r.code)}</code></td><td>${escapeHtml(r.severity)}</td><td>${r.acknowledged ? "acknowledged" : "unacknowledged"}</td><td>${escapeHtml(r.details.join(", "))}</td></tr>`,
          )
          .join("\n");

  const unverifiedItems =
    plan.unverified.length === 0
      ? "<li>None recorded.</li>"
      : plan.unverified.map((u) => `<li>${escapeHtml(u)}</li>`).join("\n");

  const testItems =
    plan.affectedTests.length === 0
      ? "<li>None detected.</li>"
      : plan.affectedTests.map((t) => `<li><code>${escapeHtml(t)}</code></li>`).join("\n");

  const conversionItems =
    !plan.conversionEvents || plan.conversionEvents.length === 0
      ? "<li>None detected.</li>"
      : plan.conversionEvents
          .map(
            (c) =>
              `<li><code>${escapeHtml(c.eventName ?? "<dynamic>")}</code> via <code>${escapeHtml(c.method)}</code> in <code>${escapeHtml(c.file)}:${c.line}</code></li>`,
          )
          .join("\n");

  const diffs =
    options.diffs ??
    plan.files.map((f) => ({ path: f.path, before: null as string | null, after: f.after }));

  const diffBlocks = diffs
    .map((d) => {
      const beforeNote =
        d.before === null
          ? `<p class="muted">Original file at <code>${escapeHtml(plan.repo.commit)}</code> was unavailable; showing target output only.</p>`
          : `<h4>Before (<code>${escapeHtml(plan.repo.commit.slice(0, 12))}</code>)</h4><pre><code>${escapeHtml(d.before)}</code></pre>`;
      return `<section class="file-diff">
<h3><code>${escapeHtml(d.path)}</code></h3>
${beforeNote}
<h4>After</h4>
<pre><code>${escapeHtml(d.after)}</code></pre>
</section>`;
    })
    .join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>FlagGrad Review Report — ${escapeHtml(plan.flag)}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; margin: 2rem auto; max-width: 960px; line-height: 1.5; color: #111827; padding: 0 1rem; }
  header { border-bottom: 2px solid #e5e7eb; padding-bottom: 1rem; margin-bottom: 1.5rem; }
  .badge { display: inline-block; padding: 0.25rem 0.6rem; border-radius: 4px; font-weight: 600; background: #e0f2fe; color: #075985; }
  table { width: 100%; border-collapse: collapse; margin: 1rem 0; }
  th, td { border: 1px solid #d1d5db; padding: 0.5rem; text-align: left; }
  th { background: #f9fafb; }
  pre { background: #f3f4f6; padding: 0.75rem; border-radius: 6px; overflow-x: auto; font-size: 0.85rem; }
  .muted { color: #4b5563; font-style: italic; }
</style>
</head>
<body>
<header>
  <h1>FlagGrad Graduation Report: <code>${escapeHtml(plan.flag)}</code></h1>
  <span class="badge">${escapeHtml(plan.decision)}</span>
</header>
<section>
  <h2>Evidence &amp; Binding</h2>
  <ul>
    <li><strong>Instance:</strong> <code>${escapeHtml(plan.instance.apiUrl)}</code> (org <code>${escapeHtml(plan.instance.organisationId)}</code>, project <code>${escapeHtml(plan.instance.projectId)}</code>, environment ID <code>${escapeHtml(plan.instance.environmentId)}</code>)</li>
    <li><strong>Experiment:</strong> <code>${escapeHtml(plan.experimentId)}</code> (environment <code>${escapeHtml(plan.environment)}</code>)</li>
    <li><strong>Selected Winner:</strong> <code>${escapeHtml(winnerText)}</code></li>
    <li><strong>SRM Source:</strong> <code>${escapeHtml(plan.srmSource)}</code></li>
    <li><strong>Verified Commit:</strong> <code>${escapeHtml(plan.repo.commit)}</code> (dirty: <code>${String(plan.repo.dirty)}</code>)</li>
    <li><strong>Plan Hash / Expires:</strong> <code>${escapeHtml(plan.planHash)}</code> (expires <code>${escapeHtml(plan.expiresAt)}</code>)</li>
  </ul>
</section>
<section>
  <h2>Readiness Reasons</h2>
  <table>
    <thead><tr><th>Code</th><th>Severity</th><th>Status</th><th>Details</th></tr></thead>
    <tbody>${reasonsRows}</tbody>
  </table>
</section>
<section>
  <h2>Unverified Assumptions</h2>
  <ul>${unverifiedItems}</ul>
</section>
<section>
  <h2>Affected Tests (Unmodified)</h2>
  <ul>${testItems}</ul>
</section>
<section>
  <h2>Conversion Tracking Calls (Preserved Untouched)</h2>
  <ul>${conversionItems}</ul>
</section>
<section>
  <h2>Planned File Changes</h2>
  ${diffBlocks || "<p>No source modifications in plan.</p>"}
</section>
<footer>
  <p class="muted">Flag archival is a separate post-deploy step (<code>flaggrad archive --confirm-deployed</code>) and must only run after deployment of verified commit scope.</p>
</footer>
</body>
</html>
`;
}
