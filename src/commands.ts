import { createHash } from "node:crypto";
import fs from "node:fs";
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
import { FlagsmithAdapterError, redactSecrets } from "./flagsmith/runner.js";
import { buildPlan, verifyAndApplyPlan } from "./plan.js";
import { evaluateReadiness } from "./readiness.js";
import { PathTraversalError } from "./repo.js";
import { scanSources } from "./scanner.js";
import type {
  CliEnvelope,
  FlagsmithClient,
  GraduationPlan,
  PlanFileEntry,
  ReasonCode,
  RepoGateway,
  Winner,
} from "./types.js";

export interface CommandDependencies {
  flagsmith: FlagsmithClient;
  repo: RepoGateway;
  apiUrl?: string;
  organisationId?: string;
  projectId?: string;
  writeStdout?: (text: string) => void;
  writeFile?: (path: string, content: string) => Promise<void>;
  readFile?: (path: string) => Promise<string>;
}

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function resolveWinner(
  rawWinner: string,
  controlVariant?: string,
): Winner {
  const lower = rawWinner.toLowerCase();
  if (lower === "on") return { kind: "boolean", value: true };
  if (lower === "off") return { kind: "boolean", value: false };
  if (lower === "control") {
    return { kind: "variant", value: controlVariant ?? "control" };
  }
  return { kind: "variant", value: rawWinner };
}

function buildUnifiedDiffSummary(
  path: string,
  before: string,
  after: string,
): string {
  const bLines = before.split(/\r?\n/);
  const aLines = after.split(/\r?\n/);
  const out = [`--- a/${path}`, `+++ b/${path}`];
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

function asObj(val: unknown): Record<string, unknown> | null {
  return val && typeof val === "object" && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

async function resolveProjectFeatureAndTags(
  flagsmith: FlagsmithClient,
  flagName: string,
  projectId: string,
  featureIdHint?: number,
) {
  let featureId = featureIdHint ?? 0;
  let cliFeat: unknown = null;
  if (featureId <= 0) {
    cliFeat = await flagsmith.getFeature(flagName);
    const idVal = asObj(cliFeat)?.id;
    if (typeof idVal === "number") featureId = idVal;
  }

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

  try {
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
          isFinal: experiment.isFinal ?? false,
        },
        notes: [
          `Instance: ${apiUrl} (env ${parsed.environment})`,
          experiment.asOf
            ? `Results as_of: ${experiment.asOf}`
            : "Results timestamp unavailable",
        ],
      };
    }

    if (parsed.command === "graduate") {
      const preWinner = resolveWinner(parsed.winner);
      const [rawExp, rawRes] = await Promise.all([
        deps.flagsmith.getExperiment(parsed.environment, parsed.experimentId),
        deps.flagsmith.getExperimentResults(
          parsed.environment,
          parsed.experimentId,
        ),
      ]);
      const experiment = normalizeExperiment(rawExp, rawRes, preWinner);
      const expFeatId = asObj(asObj(rawExp)?.feature)?.id;
      const { featureId, flag } = await resolveProjectFeatureAndTags(
        deps.flagsmith,
        parsed.flag,
        projectId,
        typeof expFeatId === "number" ? expFeatId : undefined,
      );

      const envKeysToCheck =
        parsed.environments && parsed.environments.length > 0
          ? parsed.environments
          : [parsed.environment];

      const [envResults, rawDeps] = await Promise.all([
        Promise.all(
          envKeysToCheck.map(async (envKey) => ({
            envKey,
            raw: await deps.flagsmith.getFlagInEnvironment(parsed.flag, envKey),
          })),
        ),
        featureId > 0
          ? deps.flagsmith.getFeatureDependents(parsed.environment, featureId)
          : Promise.resolve({ results: [] }),
      ]);

      const environments = envResults.map(({ envKey, raw }) =>
        normalizeEnvironmentFlag(envKey, raw),
      );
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

      const winner = resolveWinner(parsed.winner, experiment.controlVariant);

      const [commit, dirty, treeFiles] = await Promise.all([
        deps.repo.getHeadCommit(),
        deps.repo.isDirty(),
        deps.repo.listWorkingTreeFiles(),
      ]);

      const scan = scanSources(treeFiles, { flagKey: parsed.flag });
      const fileContentMap = new Map(treeFiles.map((f) => [f.path, f.content]));

      const targetFiles = [...new Set(scan.supportedRefs.map((r) => r.file))];
      const planFiles: PlanFileEntry[] = [];
      const diffStrings: string[] = [];
      const extraUncertain = [...scan.uncertainRefs];
      let applicableCodemodCount = 0;

      for (const filePath of targetFiles) {
        const before = fileContentMap.get(filePath);
        if (before === undefined) continue;
        const mod = applyCodemod({
          file: filePath,
          content: before,
          flagKey: parsed.flag,
          winner,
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

      const affectedTests = [
        ...new Set(scan.testRefs.map((r) => r.file)),
      ].sort();

      const readinessInput = {
        instance: {
          apiUrl,
          organisationId,
          projectId,
          environmentKey: parsed.environment,
        },
        flag,
        experiment,
        winner,
        environments,
        ...(parsed.environments ? { relevantEnvironments: parsed.environments } : {}),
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
        environment: parsed.environment,
        environmentsChecked: envKeysToCheck,
        files: planFiles,
        affectedTests,
      });

      if (parsed.out && !parsed.dryRun) {
        const writer =
          deps.writeFile ??
          ((p: string, c: string) => fs.promises.writeFile(p, c, "utf8"));
        await writer(parsed.out, JSON.stringify(plan, null, 2) + "\n");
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
          files: plan.files.map((f) => f.path),
          affectedTests: plan.affectedTests,
          ...(parsed.includeDiff ? { diff: diffStrings } : {}),
        },
      };
    }

    if (parsed.command === "plan apply") {
      const reader =
        deps.readFile ?? ((p: string) => fs.promises.readFile(p, "utf8"));
      let plan: GraduationPlan;
      try {
        const raw = await reader(parsed.planFile);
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

      const res = await verifyAndApplyPlan({
        plan,
        approveToken: parsed.approve,
        repo: deps.repo,
        flagsmith: deps.flagsmith,
      });

      if (!res.ok) {
        const code = res.errorCode ?? "PLAN_TAMPERED";
        const exitCode =
          code === "NOT_READY"
            ? 11
            : code === "FLAGSMITH_DRIFT" ||
                code === "REPO_DIRTY" ||
                code === "REPO_COMMIT_CHANGED" ||
                code === "FILE_CHANGED"
              ? 12
              : 14;
        return {
          ok: false,
          command: parsed.command,
          exitCode,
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
        plan: {
          file: parsed.planFile,
          token: plan.planHash.slice(0, 12),
          planHash: plan.planHash,
          files: res.writtenFiles ?? [],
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
