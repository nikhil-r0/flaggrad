import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { evaluateArchivePreconditions } from "./archive.js";
import { CliUsageError, parseCliArgs } from "./cliSpec.js";
import { applyCodemod } from "./codemod.js";
import {
  normalizeDependencies,
  normalizeEnvironmentFlag,
  normalizeExperiment,
  normalizeFlag,
  normalizeHealth,
} from "./flagsmith/normalizers.js";
import {
  FlagsmithAdapterError,
  redactSecrets,
  resolveCredentialEnvVar,
} from "./flagsmith/runner.js";
import { buildPlan, computePlanHash, verifyAndApplyPlan } from "./plan.js";
import { evaluateReadiness } from "./readiness.js";
import { PathTraversalError } from "./repo.js";
import { renderPlanHtmlReport } from "./report.js";
import { scanSources } from "./scanner.js";
import { buildSrmSnapshot } from "./snapshot.js";
import type {
  CandidateItem,
  CliEnvelope,
  DoctorCheckResult,
  FlagsmithClient,
  GraduationPlan,
  PlanFileEntry,
  ReasonCode,
  RepoGateway,
  SrmSnapshot,
} from "./types.js";
import { parseVerifyCommand, runVerifyCommand } from "./verify.js";
import { getKnownVariationValues, resolveWinner } from "./winner.js";

export interface CommandDependencies {
  flagsmith: FlagsmithClient;
  repo: RepoGateway;
  apiUrl?: string;
  organisationId?: string;
  projectId?: string;
  repoRoot?: string;
  now?: () => Date;
  writeStdout?: (text: string) => void;
  writeFile?: (path: string, content: string) => Promise<void>;
  readFile?: (path: string) => Promise<string>;
}

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function asObj(val: unknown): Record<string, unknown> | null {
  return val && typeof val === "object" && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function buildUnifiedDiffSummary(
  filePath: string,
  before: string,
  after: string,
): string {
  const bLines = before.split(/\r?\n/);
  const aLines = after.split(/\r?\n/);
  const out = [`--- a/${filePath}`, `+++ b/${filePath}`];
  const max = Math.max(bLines.length, aLines.length);
  for (let i = 0; i < max; i++) {
    const bl = bLines[i];
    const al = aLines[i];
    if (bl !== al) {
      if (bl !== undefined) out.push(`- ${bl}`);
      if (al !== undefined) out.push(`+ ${al}`);
    }
  }
  return out.join("\n");
}

interface EnvCatalogItem {
  id: string;
  name: string;
  apiKey: string;
}

async function fetchEnvCatalog(
  flagsmith: FlagsmithClient,
  projectId: string,
): Promise<EnvCatalogItem[]> {
  if (!flagsmith.listProjectEnvironments) return [];
  try {
    const raw = await flagsmith.listProjectEnvironments(projectId);
    const items = Array.isArray(raw)
      ? raw
      : Array.isArray(asObj(raw)?.results)
        ? (asObj(raw)!.results as unknown[])
        : [];
    const out: EnvCatalogItem[] = [];
    for (const item of items) {
      const r = asObj(item);
      if (!r || typeof r.api_key !== "string") continue;
      out.push({
        id: typeof r.id === "number" || typeof r.id === "string" ? String(r.id) : "",
        name: typeof r.name === "string" ? r.name : "",
        apiKey: r.api_key,
      });
    }
    return out;
  } catch {
    return [];
  }
}

function looksLikeSdkKey(raw: string): boolean {
  return raw.length >= 16 || raw.startsWith("ser.");
}

function resolveEnvMeta(
  ref: string,
  catalog: EnvCatalogItem[],
): { apiKey: string; environmentId: string; safeLabel: string } {
  const lower = ref.toLowerCase();
  const match = catalog.find(
    (e) =>
      e.apiKey === ref ||
      (e.id && e.id.toLowerCase() === lower) ||
      (e.name && e.name.toLowerCase() === lower),
  );
  if (match) {
    const envId = match.id || `env_${sha256(match.apiKey).slice(0, 8)}`;
    const safeLabel = match.name || envId;
    return { apiKey: match.apiKey, environmentId: envId, safeLabel };
  }
  const safeId = looksLikeSdkKey(ref) ? `env_${sha256(ref).slice(0, 8)}` : ref;
  return { apiKey: ref, environmentId: safeId, safeLabel: safeId };
}

async function resolveProjectFeatureAndTags(
  flagsmith: FlagsmithClient,
  flagName: string,
  projectId: string,
) {
  const cliFeat = await flagsmith.getFeature(flagName);
  const idVal = asObj(cliFeat)?.id;
  const featureId = typeof idVal === "number" ? idVal : 0;

  const [rawProjectFeat, rawTags] = await Promise.all([
    featureId > 0
      ? flagsmith.getProjectFeature(projectId, featureId)
      : Promise.resolve(cliFeat),
    flagsmith.listProjectTags(projectId),
  ]);

  return {
    featureId,
    flag: normalizeFlag(rawProjectFeat ?? cliFeat, rawTags),
  };
}

async function readOptionalFile(
  filePath: string,
  deps: CommandDependencies,
): Promise<string | null> {
  if (deps.readFile) {
    try {
      return await deps.readFile(filePath);
    } catch {
      return null;
    }
  }
  try {
    return await deps.repo.readFile(filePath);
  } catch {
    try {
      return await fs.promises.readFile(filePath, "utf8");
    } catch {
      return null;
    }
  }
}

async function writeOutputFile(
  targetPath: string,
  content: string,
  deps: CommandDependencies,
): Promise<void> {
  if (deps.writeFile) {
    await deps.writeFile(targetPath, content);
    return;
  }
  if (!path.isAbsolute(targetPath)) {
    try {
      await deps.repo.writeFilesAtomic([{ path: targetPath, content }]);
      return;
    } catch (err) {
      if (err instanceof PathTraversalError) throw err;
    }
  }
  await fs.promises.mkdir(path.dirname(targetPath), { recursive: true });
  await fs.promises.writeFile(targetPath, content, "utf8");
}

export async function runCliCommand(
  argv: string[],
  deps: CommandDependencies,
): Promise<CliEnvelope> {
  let parsed;
  try {
    parsed = parseCliArgs(argv);
  } catch (err) {
    if (err instanceof CliUsageError) {
      return {
        ok: false,
        command: err.commandName,
        exitCode: 2,
        error: {
          code: "USAGE_ERROR",
          message: redactSecrets(err.message),
        },
      };
    }
    throw err;
  }

  const apiUrl =
    deps.apiUrl ?? process.env.FLAGSMITH_API_URL ?? "http://localhost:8000";
  const organisationId =
    deps.organisationId ?? process.env.FLAGSMITH_ORGANISATION ?? "1";
  const projectId = deps.projectId ?? process.env.FLAGSMITH_PROJECT ?? "1";
  const clock = deps.now ?? (() => new Date());

  try {
    if (parsed.command === "doctor") {
      const checks: DoctorCheckResult[] = [];
      const nodeMajor = Number.parseInt(process.versions.node.split(".")[0] ?? "0", 10);
      checks.push(
        nodeMajor >= 20
          ? {
              id: "node.version",
              status: "pass",
              message: `Node.js v${process.versions.node} detected.`,
            }
          : {
              id: "node.version",
              status: "fail",
              message: `Node.js v${process.versions.node} is below >= 20.`,
              hint: "Install Node.js 20 or newer.",
            },
      );

      let cliOk = false;
      try {
        const ver = await deps.flagsmith.getCliVersion();
        cliOk = true;
        checks.push({
          id: "cli.version",
          status: ver.includes("2.") ? "pass" : "warn",
          message: `Flagsmith CLI ${ver} detected.`,
          ...(ver.includes("2.0.")
            ? {}
            : { hint: "Tested against Flagsmith CLI 2.0.0." }),
        });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        checks.push({
          id: "cli.version",
          status: "fail",
          message: redactSecrets(msg),
          hint: "Install official `flagsmith` CLI v2+ on PATH.",
        });
      }

      const credVar = resolveCredentialEnvVar(apiUrl);
      const hasHostCred = Boolean(process.env[credVar]);
      const hasDefaultCred = Boolean(process.env.FLAGSMITH_API_KEY);
      checks.push(
        hasHostCred || hasDefaultCred
          ? {
              id: "cli.auth",
              status: "pass",
              message: hasHostCred
                ? `Credential env var ${credVar} is set.`
                : `Fallback FLAGSMITH_API_KEY is set (expected host-scoped var: ${credVar}).`,
            }
          : {
              id: "cli.auth",
              status: "fail",
              message: `Expected credential env var ${credVar} (or FLAGSMITH_API_KEY) is unset.`,
              hint: `Export ${credVar}=<master-api-key> (run \`npm run seed:demo\` for local Docker).`,
            },
      );

      if (cliOk) {
        let projectOk = false;
        try {
          await deps.flagsmith.listProjectTags(projectId);
          projectOk = true;
          checks.push({
            id: "api.reachable",
            status: "pass",
            message: `Flagsmith API reachable at ${apiUrl} (project ${projectId} accessible).`,
          });
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          checks.push({
            id: "api.reachable",
            status: "fail",
            message: redactSecrets(msg),
            hint: `Verify Flagsmith is running at ${apiUrl} and ${credVar} has access to project ${projectId}.`,
          });
        }

        // DOC-5: Experimentation warehouse connection check (A12)
        if (projectOk && deps.flagsmith.getWarehouseConnections) {
          const envCatalog = await fetchEnvCatalog(deps.flagsmith, projectId);
          const targetEnvKey = parsed.environment
            ? resolveEnvMeta(parsed.environment, envCatalog).apiKey
            : envCatalog[0]?.apiKey;
          if (!targetEnvKey) {
            checks.push({
              id: "experimentation.warehouse",
              status: "warn",
              message: "Warehouse connection check skipped (no project environment resolved).",
              hint: "Pass --environment <env-key> to verify Experimentation warehouse connections.",
            });
          } else {
            try {
              const rawWh = await deps.flagsmith.getWarehouseConnections(targetEnvKey);
              const whItems = Array.isArray(rawWh)
                ? rawWh
                : Array.isArray(asObj(rawWh)?.results)
                  ? (asObj(rawWh)!.results as unknown[])
                  : [];
              checks.push(
                whItems.length > 0
                  ? {
                      id: "experimentation.warehouse",
                      status: "pass",
                      message: `Experimentation warehouse connection configured (${whItems.length}).`,
                    }
                  : {
                      id: "experimentation.warehouse",
                      status: "warn",
                      message:
                        "No warehouse connection configured for Experimentation in this environment.",
                      hint: "Configure a warehouse connection in Flagsmith before relying on native Experimentation.",
                    },
              );
            } catch (e) {
              const msg = e instanceof Error ? e.message : String(e);
              checks.push({
                id: "experimentation.warehouse",
                status: "warn",
                message: redactSecrets(msg),
                hint: "Pass --environment <env-key> or verify warehouse-connections permissions.",
              });
            }
          }
        }
      }

      try {
        const head = await deps.repo.getHeadCommit();
        const dirty = await deps.repo.isDirty();
        checks.push({
          id: "git.repo",
          status: "pass",
          message: `Git repository verified at ${head.slice(0, 12)}.`,
        });
        checks.push(
          dirty
            ? {
                id: "git.clean",
                status: "warn",
                message: "Git working tree has uncommitted changes.",
                hint: "Clean working tree is required before running `flaggrad plan apply`.",
              }
            : {
                id: "git.clean",
                status: "pass",
                message: "Git working tree is clean.",
              },
        );
      } catch {
        checks.push({
          id: "git.repo",
          status: "fail",
          message: "Current target is not a valid Git repository with HEAD commit.",
          hint: "Run inside a Git repository or pass --repo <path>.",
        });
      }

      const anyFail = checks.some((c) => c.status === "fail");
      return {
        ok: !anyFail,
        command: parsed.command,
        exitCode: anyFail ? 16 : 0,
        checks,
      };
    }

    if (parsed.command === "experiment inspect") {
      const [rawExp, rawRes] = await Promise.all([
        deps.flagsmith.getExperiment(parsed.environment, parsed.experimentId),
        deps.flagsmith.getExperimentResults(
          parsed.environment,
          parsed.experimentId,
        ),
      ]);
      const experiment = normalizeExperiment(rawExp, rawRes);
      return {
        ok: true,
        command: parsed.command,
        exitCode: 0,
        experiment: {
          id: experiment.id,
          status: experiment.status,
          variants: experiment.variants,
          resultsAvailable: experiment.resultsAvailable,
          srm: experiment.srm,
          srmPValue: experiment.srmPValue ?? null,
          sample: experiment.sample,
          asOf: experiment.asOf ?? null,
          isFinal: experiment.isFinal ?? "unknown",
        },
        notes: [
          `Instance: ${apiUrl} (envId ${resolveEnvMeta(parsed.environment, await fetchEnvCatalog(deps.flagsmith, projectId)).environmentId})`,
          experiment.asOf
            ? `Results as_of: ${experiment.asOf}`
            : "Results timestamp unavailable",
        ],
      };
    }

    if (parsed.command === "experiment snapshot") {
      const envCatalog = await fetchEnvCatalog(deps.flagsmith, projectId);
      const envMeta = resolveEnvMeta(parsed.environment, envCatalog);
      const [rawExp, rawRes] = await Promise.all([
        deps.flagsmith.getExperiment(envMeta.apiKey, parsed.experimentId),
        deps.flagsmith.getExperimentResults(envMeta.apiKey, parsed.experimentId),
      ]);
      const experiment = normalizeExperiment(rawExp, rawRes);
      const snapshot = buildSrmSnapshot({
        instance: {
          apiUrl,
          organisationId,
          projectId,
          environmentId: envMeta.environmentId,
        },
        experimentId: experiment.id || parsed.experimentId,
        results: {
          asOf: experiment.asOf ?? null,
          isFinal: experiment.isFinal === true,
          srmPValue: experiment.srmPValue ?? null,
          exposures: experiment.exposures ?? {},
        },
        now: clock,
      });

      const outPath =
        parsed.out ?? `.flaggrad/evidence/${snapshot.experimentId}.json`;
      await writeOutputFile(
        outPath,
        JSON.stringify(snapshot, null, 2) + "\n",
        deps,
      );

      return {
        ok: true,
        command: parsed.command,
        exitCode: 0,
        snapshot: {
          file: outPath,
          experimentId: snapshot.experimentId,
          srmPValue: snapshot.results.srmPValue,
          contentHash: snapshot.contentHash,
        },
      };
    }

    if (parsed.command === "candidates") {
      if (!deps.flagsmith.listExperiments) {
        throw new FlagsmithAdapterError(
          "API_ERROR",
          "Experiments list endpoint is unavailable on this Flagsmith client.",
        );
      }

      const envCatalog = await fetchEnvCatalog(deps.flagsmith, projectId);
      const envMeta = resolveEnvMeta(parsed.environment, envCatalog);
      const [rawExps, rawFeatList, rawTags, treeFiles] = await Promise.all([
        deps.flagsmith.listExperiments(envMeta.apiKey),
        deps.flagsmith.listFeatures({ includeArchived: true }),
        deps.flagsmith.listProjectTags(projectId),
        deps.repo.listWorkingTreeFiles(),
      ]);

      const expItems = Array.isArray(rawExps)
        ? rawExps
        : Array.isArray(asObj(rawExps)?.results)
          ? (asObj(rawExps)!.results as unknown[])
          : null;
      if (!expItems) {
        throw new FlagsmithAdapterError(
          "API_ERROR",
          "Unable to parse experiments list payload from Flagsmith.",
        );
      }

      const featItems = Array.isArray(rawFeatList)
        ? rawFeatList
        : Array.isArray(asObj(rawFeatList)?.results)
          ? (asObj(rawFeatList)!.results as unknown[])
          : [];
      const archivedById = new Map<number, boolean>();
      const tagsById = new Map<number, unknown[]>();
      for (const fi of featItems) {
        const fr = asObj(fi);
        if (!fr || typeof fr.id !== "number") continue;
        if (typeof fr.is_archived === "boolean") archivedById.set(fr.id, fr.is_archived);
        if (Array.isArray(fr.tags)) tagsById.set(fr.id, fr.tags);
      }

      const rankOrder: Record<CandidateItem["state"], number> = {
        archived_but_referenced: 0,
        ready_to_graduate: 1,
        graduated_pending_archive: 2,
        protected: 3,
        done: 4,
      };

      const scanCache = new Map<
        string,
        { supported: number; uncertain: number; test: number }
      >();
      const candidates: CandidateItem[] = [];

      for (const rawExp of expItems) {
        const expRec = asObj(rawExp);
        if (!expRec) continue;
        const expNorm = normalizeExperiment(expRec, null);
        if (!parsed.all && expNorm.status !== "completed") continue;
        const featName = expNorm.featureName ?? "";
        if (!featName) continue;

        let counts = scanCache.get(featName);
        if (!counts) {
          const s = scanSources(treeFiles, { flagKey: featName });
          counts = {
            supported: s.supportedRefs.length,
            uncertain: s.uncertainRefs.length,
            test: s.testRefs.length,
          };
          scanCache.set(featName, counts);
        }

        const featObj = asObj(expRec.feature) ?? {};
        const mergedRawFeat = {
          ...featObj,
          ...(typeof expNorm.featureId === "number" &&
          archivedById.has(expNorm.featureId)
            ? { is_archived: archivedById.get(expNorm.featureId) }
            : {}),
          ...(typeof expNorm.featureId === "number" &&
          tagsById.has(expNorm.featureId) &&
          !Array.isArray(featObj.tags)
            ? { tags: tagsById.get(expNorm.featureId) }
            : {}),
        };
        const flagEv = normalizeFlag(mergedRawFeat, rawTags);

        const totalRefs = counts.supported + counts.uncertain + counts.test;
        const isArchived = flagEv.archived === true;
        const isProtected =
          flagEv.tags.status === "verified" &&
          flagEv.tags.tags.some(
            (t) =>
              t.isPermanent ||
              ["protected", "donotdelete", "permanent"].includes(t.label.toLowerCase()),
          );

        let state: CandidateItem["state"];
        if (isArchived && totalRefs > 0) state = "archived_but_referenced";
        else if (isArchived) state = "done";
        else if (isProtected) state = "protected";
        else if (totalRefs === 0) state = "graduated_pending_archive";
        else state = "ready_to_graduate";

        candidates.push({
          experimentId: expNorm.id,
          flag: featName,
          rolloutVariant: expNorm.rolloutKey ?? null,
          status: expNorm.status,
          state,
          refs: counts,
        });
      }

      candidates.sort((a, b) => {
        const diff = rankOrder[a.state] - rankOrder[b.state];
        return diff !== 0 ? diff : a.experimentId.localeCompare(b.experimentId);
      });

      return {
        ok: true,
        command: parsed.command,
        exitCode: 0,
        candidates,
      };
    }

    if (parsed.command === "graduate") {
      const envCatalog = await fetchEnvCatalog(deps.flagsmith, projectId);
      const primaryMeta = resolveEnvMeta(parsed.environment, envCatalog);

      const [{ featureId, flag }, rawExp, rawRes] = await Promise.all([
        resolveProjectFeatureAndTags(deps.flagsmith, parsed.flag, projectId),
        deps.flagsmith.getExperiment(primaryMeta.apiKey, parsed.experimentId),
        deps.flagsmith.getExperimentResults(primaryMeta.apiKey, parsed.experimentId),
      ]);

      const preliminaryExp = normalizeExperiment(rawExp, rawRes);
      const winnerRes = resolveWinner(parsed.winner, flag, preliminaryExp);
      const winner = winnerRes.status === "resolved" ? winnerRes.winner : null;
      const experiment = normalizeExperiment(rawExp, rawRes, winner);

      const envKeysToCheck =
        parsed.environments && parsed.environments.length > 0
          ? parsed.environments
          : [parsed.environment];
      const checkMetas = envKeysToCheck.map((e) => resolveEnvMeta(e, envCatalog));

      const [envResults, rawDeps] = await Promise.all([
        Promise.all(
          checkMetas.map(async (meta) => ({
            meta,
            raw: await deps.flagsmith.getFlagInEnvironment(parsed.flag, meta.apiKey),
          })),
        ),
        featureId > 0
          ? deps.flagsmith.getFeatureDependents(primaryMeta.apiKey, featureId)
          : Promise.resolve({ results: [] }),
      ]);

      const environments = envResults.map(({ meta, raw }) => {
        const normalized = normalizeEnvironmentFlag(meta.safeLabel, raw, meta.safeLabel);
        return { ...normalized, id: meta.environmentId };
      });
      const dependencies = normalizeDependencies(rawDeps);

      let health: "healthy" | "unhealthy" | "not_checked" = "not_checked";
      if (deps.flagsmith.getFeatureHealthEvents && featureId > 0) {
        try {
          const rawHealth = await deps.flagsmith.getFeatureHealthEvents(projectId);
          health = normalizeHealth(rawHealth, featureId);
        } catch {
          health = "not_checked";
        }
      }

      // Load SRM continuity snapshot if present (`SNP-*`, `RDY-23`)
      const snapshotPath =
        parsed.snapshot ?? `.flaggrad/evidence/${experiment.id || parsed.experimentId}.json`;
      let snapshot: SrmSnapshot | null = null;
      const rawSnap = await readOptionalFile(snapshotPath, deps);
      if (rawSnap !== null) {
        try {
          snapshot = JSON.parse(rawSnap) as SrmSnapshot;
        } catch {
          snapshot = null;
        }
      }

      const [commit, dirty, treeFiles] = await Promise.all([
        deps.repo.getHeadCommit(),
        deps.repo.isDirty(),
        deps.repo.listWorkingTreeFiles(),
      ]);

      const variantValues = getKnownVariationValues(flag);
      const variantKeys =
        experiment.variants.length > 0
          ? experiment.variants
          : flag.variants.length > 0
            ? flag.variants
            : undefined;
      const scan = scanSources(treeFiles, {
        flagKey: parsed.flag,
        ...(variantValues ? { variantValues } : {}),
        ...(variantKeys ? { variantKeys } : {}),
      });
      const fileContentMap = new Map(treeFiles.map((f) => [f.path, f.content]));

      const targetFiles = [...new Set(scan.supportedRefs.map((r) => r.file))];
      const planFiles: PlanFileEntry[] = [];
      const diffStrings: string[] = [];
      const extraUncertain = [...scan.uncertainRefs];
      let applicableCodemodCount = 0;

      if (winner) {
        for (const filePath of targetFiles) {
          const before = fileContentMap.get(filePath);
          if (before === undefined) continue;
          const mod = applyCodemod({
            file: filePath,
            content: before,
            flagKey: parsed.flag,
            winner,
            ...(variantValues ? { variantValues } : {}),
            ...(variantKeys ? { variantKeys } : {}),
          });
          applicableCodemodCount += mod.applied.length;
          for (const s of mod.skipped) {
            extraUncertain.push({
              scope: "flag",
              flagKey: parsed.flag,
              file: filePath,
              line: s.line,
              reason: s.reason,
            });
          }
          if (mod.changed) {
            planFiles.push({
              path: filePath,
              beforeSha256: sha256(before),
              after: mod.output,
              afterSha256: sha256(mod.output),
            });
            if (parsed.includeDiff) {
              diffStrings.push(buildUnifiedDiffSummary(filePath, before, mod.output));
            }
          }
        }
      }

      const affectedTests = [...new Set(scan.testRefs.map((r) => r.file))].sort();
      const readinessInput = {
        instance: {
          apiUrl,
          organisationId,
          projectId,
          environmentId: primaryMeta.environmentId,
        },
        flag,
        experiment,
        winner,
        ...(winnerRes.status === "error"
          ? { winnerResolutionError: winnerRes.reasonCode }
          : {}),
        snapshot,
        environments,
        relevantEnvironments: checkMetas.map((m) => m.safeLabel),
        dependencies,
        health,
        code: {
          ref: "HEAD",
          commit,
          dirty,
          supportedCount: scan.supportedRefs.length,
          uncertainRefs: extraUncertain,
          repoDynamicFindings: scan.repoDynamicFindings,
          testRefsCount: scan.testRefs.length,
          applicableCodemodCount,
        },
        acknowledged: (parsed.ack ?? []) as ReasonCode[],
      };

      const report = evaluateReadiness(readinessInput);

      if (report.decision === "BLOCKED") {
        return {
          ok: false,
          command: parsed.command,
          exitCode: 10,
          decision: "BLOCKED",
          reasons: report.reasons,
          notes: report.notes,
        };
      }

      const plan = buildPlan({
        readinessInput,
        report,
        environment: primaryMeta.safeLabel,
        environmentsChecked: checkMetas.map((m) => m.safeLabel),
        files: planFiles,
        affectedTests,
        ...(scan.conversionRefs.length > 0
          ? { conversionEvents: scan.conversionRefs }
          : {}),
        ...(parsed.ttl !== undefined ? { ttlHours: parsed.ttl } : {}),
        now: clock,
      });

      if (parsed.out && !parsed.dryRun) {
        await writeOutputFile(
          parsed.out,
          JSON.stringify(plan, null, 2) + "\n",
          deps,
        );
      }

      const exitCode = report.decision === "NEEDS_REVIEW" ? 11 : 0;
      return {
        ok: exitCode === 0,
        command: parsed.command,
        exitCode,
        decision: report.decision,
        reasons: report.reasons,
        notes: report.notes,
        plan: {
          ...(parsed.out && !parsed.dryRun ? { file: parsed.out } : {}),
          token: plan.planHash.slice(0, 12),
          planHash: plan.planHash,
          expiresAt: plan.expiresAt,
          files: plan.files.map((f) => f.path),
          affectedTests: plan.affectedTests,
          ...(plan.conversionEvents && plan.conversionEvents.length > 0
            ? { conversionEvents: plan.conversionEvents }
            : {}),
          ...(parsed.includeDiff ? { diff: diffStrings } : {}),
        },
      };
    }

    if (parsed.command === "plan apply") {
      // Validate --verify command syntax before reading/mutating files (VER-2 -> exit 2 on shell operators)
      if (parsed.verify !== undefined) {
        parseVerifyCommand(parsed.verify);
      }

      const raw = await readOptionalFile(parsed.planFile, deps);
      if (raw === null) {
        return {
          ok: false,
          command: parsed.command,
          exitCode: 14,
          error: {
            code: "PLAN_TAMPERED",
            message: `Unable to read graduation plan file: ${parsed.planFile}`,
          },
        };
      }

      let plan: GraduationPlan;
      try {
        plan = JSON.parse(raw) as GraduationPlan;
      } catch {
        return {
          ok: false,
          command: parsed.command,
          exitCode: 14,
          error: {
            code: "PLAN_TAMPERED",
            message: `Unable to parse graduation plan file: ${parsed.planFile}`,
          },
        };
      }

      const verifyCwd =
        deps.repoRoot ??
        ((deps.repo as { root?: string }).root ?? process.cwd());
      const absPlanPath = path.resolve(verifyCwd, parsed.planFile);
      const relPlanPath = path
        .relative(path.resolve(verifyCwd), absPlanPath)
        .replace(/\\/g, "/");
      const ignoreDirtyPaths =
        relPlanPath && !relPlanPath.startsWith("..") && !path.isAbsolute(relPlanPath)
          ? [relPlanPath]
          : undefined;

      const res = await verifyAndApplyPlan({
        plan,
        approveToken: parsed.approve,
        repo: deps.repo,
        flagsmith: deps.flagsmith,
        now: clock,
        ...(ignoreDirtyPaths ? { ignoreDirtyPaths } : {}),
        ...(parsed.verify !== undefined
          ? {
              runVerify: () =>
                runVerifyCommand(parsed.verify!, {
                  cwd: verifyCwd,
                  ...(parsed.verifyTimeout !== undefined
                    ? { timeoutSeconds: parsed.verifyTimeout }
                    : {}),
                }),
            }
          : {}),
      });

      if (!res.ok) {
        const code = res.errorCode ?? "PLAN_TAMPERED";
        const exitCode =
          code === "VERIFY_FAILED"
            ? 15
            : code === "NOT_READY"
              ? 11
              : code === "FLAGSMITH_DRIFT" ||
                  code === "REPO_DIRTY" ||
                  code === "REPO_COMMIT_CHANGED" ||
                  code === "FILE_CHANGED" ||
                  code === "PLAN_EXPIRED"
                ? 12
                : 14;
        return {
          ok: false,
          command: parsed.command,
          exitCode,
          ...(parsed.verify !== undefined && res.verifyResult
            ? {
                verify: {
                  command: parsed.verify,
                  passed: false,
                  exitCode: res.verifyResult.exitCode,
                  outputTail: res.verifyResult.outputTail,
                },
              }
            : {}),
          error: {
            code,
            message: redactSecrets(res.message ?? "Plan apply refused."),
          },
        };
      }

      return {
        ok: true,
        command: parsed.command,
        exitCode: 0,
        ...(parsed.verify !== undefined && res.verifyResult
          ? {
              verify: {
                command: parsed.verify,
                passed: true,
                exitCode: 0,
                outputTail: res.verifyResult.outputTail,
              },
            }
          : {}),
        plan: {
          file: parsed.planFile,
          token: plan.planHash.slice(0, 12),
          planHash: plan.planHash,
          expiresAt: plan.expiresAt,
          files: res.writtenFiles ?? [],
          affectedTests: plan.affectedTests,
        },
      };
    }

    if (parsed.command === "plan report") {
      const raw = await readOptionalFile(parsed.planFile, deps);
      if (raw === null) {
        return {
          ok: false,
          command: parsed.command,
          exitCode: 14,
          error: {
            code: "PLAN_TAMPERED",
            message: `Unable to read plan file: ${parsed.planFile}`,
          },
        };
      }
      let plan: GraduationPlan;
      try {
        plan = JSON.parse(raw) as GraduationPlan;
      } catch {
        return {
          ok: false,
          command: parsed.command,
          exitCode: 14,
          error: {
            code: "PLAN_TAMPERED",
            message: `Unable to parse plan file: ${parsed.planFile}`,
          },
        };
      }
      const { planHash, ...withoutHash } = plan;
      if (!planHash || computePlanHash(withoutHash) !== planHash) {
        return {
          ok: false,
          command: parsed.command,
          exitCode: 14,
          error: {
            code: "PLAN_TAMPERED",
            message: "Plan hash mismatch: refusing to generate report.",
          },
        };
      }

      const beforeMap = new Map<string, string>();
      try {
        const refFiles = await deps.repo.listRefFiles(plan.repo.commit);
        for (const rf of refFiles.files) beforeMap.set(rf.path, rf.content);
      } catch {
        // Diff "before" unavailable: report notes this cleanly (§13.3)
      }

      const diffs = plan.files.map((f) => ({
        path: f.path,
        before: beforeMap.get(f.path) ?? null,
        after: f.after,
      }));
      const html = renderPlanHtmlReport({ plan, diffs });
      await writeOutputFile(parsed.htmlOut, html, deps);

      return {
        ok: true,
        command: parsed.command,
        exitCode: 0,
        plan: {
          file: parsed.htmlOut,
          token: plan.planHash.slice(0, 12),
          planHash: plan.planHash,
          expiresAt: plan.expiresAt,
          files: plan.files.map((f) => f.path),
          affectedTests: plan.affectedTests,
        },
      };
    }

    if (parsed.command === "archive") {
      let refData: { commit: string; files: Array<{ path: string; content: string }> };
      try {
        refData = await deps.repo.listRefFiles(parsed.ref);
      } catch {
        return {
          ok: false,
          command: parsed.command,
          exitCode: 13,
          error: {
            code: "NO_REPOSITORY_VERIFIED",
            message: `Could not verify git repository or ref "${parsed.ref}".`,
          },
        };
      }

      // Fresh metadata fetch immediately before gating/mutation (ARC-4, ARC-5)
      const { flag } = await resolveProjectFeatureAndTags(
        deps.flagsmith,
        parsed.flag,
        projectId,
      );

      const scan = scanSources(refData.files, { flagKey: parsed.flag });
      const check = evaluateArchivePreconditions({
        flag,
        ref: parsed.ref,
        commit: refData.commit,
        filesScanned: scan.filesScanned,
        scan,
        confirmDeployed: parsed.confirmDeployed,
        repoVerified: true,
      });

      if (!check.allowed) {
        return {
          ok: false,
          command: parsed.command,
          exitCode: 13,
          archive: {
            archived: false,
            ref: parsed.ref,
            commit: refData.commit,
            filesScanned: scan.filesScanned,
            warnings: check.warnings,
            scopeNote: check.scopeNote,
          },
          error: {
            code: check.refusalCode ?? "ARCHIVE_REFUSED",
            message: `Archive refused: ${check.refusalCode}. ${check.scopeNote}`,
          },
        };
      }

      if (!parsed.dryRun) {
        await deps.flagsmith.archiveFeature(parsed.flag);
      }

      return {
        ok: true,
        command: parsed.command,
        exitCode: 0,
        archive: {
          archived: !parsed.dryRun,
          ref: parsed.ref,
          commit: refData.commit,
          filesScanned: scan.filesScanned,
          warnings: check.warnings,
          scopeNote: check.scopeNote,
        },
      };
    }

    return {
      ok: false,
      command: "flaggrad",
      exitCode: 2,
      error: { code: "USAGE_ERROR", message: "Unsupported command." },
    };
  } catch (err) {
    if (err instanceof CliUsageError) {
      return {
        ok: false,
        command: err.commandName,
        exitCode: 2,
        error: {
          code: "USAGE_ERROR",
          message: redactSecrets(err.message),
        },
      };
    }
    if (err instanceof FlagsmithAdapterError) {
      return {
        ok: false,
        command: parsed.command,
        exitCode: 20,
        error: {
          code: err.code,
          message: redactSecrets(err.message),
        },
      };
    }
    if (err instanceof PathTraversalError) {
      return {
        ok: false,
        command: parsed.command,
        exitCode: 2,
        error: {
          code: "PATH_TRAVERSAL",
          message: redactSecrets(err.message),
        },
      };
    }
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      command: parsed.command,
      exitCode: 20,
      error: {
        code: "INTERNAL_ERROR",
        message: redactSecrets(msg),
      },
    };
  }
}
