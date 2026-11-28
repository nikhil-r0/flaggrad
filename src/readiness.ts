import type {
  Decision,
  EnvironmentEvidence,
  ReadinessInput,
  ReadinessReport,
  Reason,
  ReasonCode,
  Winner,
} from "./types.js";

const PROTECTED_TAG_NAMES = new Set(["protected", "donotdelete", "permanent"]);

function servedMatchesWinner(env: EnvironmentEvidence, winner: Winner): boolean {
  if (env.enabled === "unknown") return false;
  if (env.served.kind === "unknown" || env.served.kind === "split") return false;
  if (winner.kind === "boolean") {
    return env.served.kind === "boolean" && env.served.value === winner.value;
  }
  return env.served.kind === "variant" && env.served.value === winner.value;
}

function isWinnerValid(input: ReadinessInput): "missing" | "invalid" | "valid" {
  const { winner, flag, experiment } = input;
  if (!winner) return "missing";

  const knownVariants =
    experiment.variants.length > 0 ? experiment.variants : flag.variants;

  if (flag.type === "multivariate") {
    if (winner.kind !== "variant") return "invalid";
    if (knownVariants.length > 0 && !knownVariants.includes(winner.value)) {
      return "invalid";
    }
    return "valid";
  }

  if (flag.type === "standard") {
    return winner.kind === "boolean" ? "valid" : "invalid";
  }

  // Flag type unknown: fail closed against winner validation
  if (winner.kind === "variant" && knownVariants.includes(winner.value)) {
    return "valid";
  }
  return "invalid";
}

export function evaluateReadiness(input: ReadinessInput): ReadinessReport {
  const ackSet = new Set<ReasonCode>(input.acknowledged ?? []);
  const reasonsMap = new Map<ReasonCode, Reason>();
  const unverified: string[] = [];

  const addReason = (
    code: ReasonCode,
    severity: "block" | "review",
    details: string[] = [],
  ): void => {
    const existing = reasonsMap.get(code);
    const mergedDetails = existing
      ? [...new Set([...existing.details, ...details])]
      : [...new Set(details)];
    reasonsMap.set(code, {
      code,
      severity,
      // Block reasons can never be acknowledged (RDY-16)
      acknowledged: severity === "review" ? ackSet.has(code) : false,
      details: mergedDetails,
    });
  };

  // 1. Experiment status checks (RDY-1)
  if (
    (input.experiment.featureName &&
      input.flag.name &&
      input.experiment.featureName !== input.flag.name) ||
    (input.experiment.featureId &&
      input.flag.id &&
      input.experiment.featureId !== input.flag.id)
  ) {
    addReason("EXPERIMENT_FLAG_MISMATCH", "block", [
      `flag: ${input.flag.name}`,
      `experiment_feature: ${input.experiment.featureName ?? input.experiment.featureId}`,
    ]);
  }

  if (input.experiment.status === "not_found") {
    addReason("EXPERIMENT_NOT_FOUND", "block", [input.experiment.id]);
  } else if (input.experiment.status === "running") {
    addReason("EXPERIMENT_RUNNING", "block", [input.experiment.id]);
  } else if (input.experiment.status === "unknown") {
    addReason("EXPERIMENT_STATUS_UNKNOWN", "block", [input.experiment.id]);
  }

  // 2. Results & statistical checks (RDY-2, RDY-3, RDY-15)
  if (!input.experiment.resultsAvailable) {
    addReason("RESULTS_UNAVAILABLE", "block");
  } else {
    if (input.experiment.srm === "fail") {
      addReason("SRM_FAILED", "block");
    } else if (input.experiment.srm === "unknown") {
      addReason("SRM_UNKNOWN", "review", ["srm_p_value unavailable"]);
      unverified.push("SRM check was not computed by Flagsmith (srm_p_value: null)");
    }

    if (input.experiment.sample === "insufficient") {
      addReason("SAMPLE_INSUFFICIENT", "block");
    } else if (input.experiment.sample === "unknown") {
      addReason("SAMPLE_UNKNOWN", "block");
    }
  }

  // 3. Protected & archived flag checks (RDY-4, RDY-7)
  if (input.flag.tags.status === "unknown") {
    addReason("PROTECTED_FLAG", "block", [
      "tag_metadata_unknown",
      input.flag.tags.reason,
    ]);
    unverified.push("Flag protection tags could not be verified");
  } else {
    const protectedTags = input.flag.tags.tags
      .filter(
        (t) => t.isPermanent || PROTECTED_TAG_NAMES.has(t.label.toLowerCase()),
      )
      .map((t) => t.label);
    if (protectedTags.length > 0) {
      addReason("PROTECTED_FLAG", "block", protectedTags);
    }
  }

  if (input.flag.archived === true) {
    addReason("ALREADY_ARCHIVED", "block");
  } else if (input.flag.archived === "unknown") {
    addReason("ALREADY_ARCHIVED", "block", ["archive_status_unknown"]);
    unverified.push("Flag archive status could not be verified");
  }

  // 4. Winner validation (RDY-5)
  const winnerCheck = isWinnerValid(input);
  if (winnerCheck === "missing") {
    addReason("WINNER_MISSING", "block");
  } else if (winnerCheck === "invalid") {
    addReason("WINNER_INVALID", "block");
  }

  // 5. Feature Health [P1] (RDY-6)
  if (input.health === "unhealthy") {
    addReason("HEALTH_UNHEALTHY", "block");
  } else if (input.health === "not_checked") {
    unverified.push("Feature Health was not checked");
  }

  // 6. Code references & codemod applicability (RDY-8, RDY-14)
  if (
    input.code.supportedCount === 0 &&
    input.code.uncertainRefs.length === 0
  ) {
    addReason("NO_CODE_REFERENCES", "block");
  } else if (
    input.code.supportedCount === 0 ||
    input.code.applicableCodemodCount === 0
  ) {
    addReason("NO_APPLICABLE_CODEMOD", "block");
  }

  if (input.code.uncertainRefs.length > 0) {
    addReason(
      "UNCERTAIN_REFERENCES",
      "review",
      input.code.uncertainRefs.map((r) => `${r.file}:${r.line}:${r.reason}`),
    );
  }

  // 7. Environment checks (RDY-9, RDY-10, RDY-11, RDY-12)
  let checkedEnvs: EnvironmentEvidence[] = [];
  if (input.environments.length === 0) {
    addReason("ENVIRONMENT_NOT_FOUND", "block", ["no environments in evidence"]);
  } else if (input.relevantEnvironments && input.relevantEnvironments.length > 0) {
    const missing: string[] = [];
    for (const reqEnv of input.relevantEnvironments) {
      const needle = reqEnv.toLowerCase();
      const match = input.environments.find(
        (e) =>
          e.key.toLowerCase() === needle ||
          (e.name !== undefined && e.name.toLowerCase() === needle),
      );
      if (!match) missing.push(reqEnv);
      else checkedEnvs.push(match);
    }
    if (missing.length > 0) {
      addReason("ENVIRONMENT_NOT_FOUND", "block", missing);
    }
  } else {
    checkedEnvs = [...input.environments];
  }

  for (const env of checkedEnvs) {
    if (env.enabled === "unknown" || env.served.kind === "unknown") {
      addReason("ENV_STATE_UNKNOWN", "review", [env.key]);
    } else if (input.winner && !servedMatchesWinner(env, input.winner)) {
      addReason("ENV_DISAGREEMENT", "review", [env.key]);
    }

    if (env.segmentOverrides === "present") {
      addReason("SEGMENT_OVERRIDES_PRESENT", "review", [env.key]);
      unverified.push(
        `Segment overrides exist in ${env.key} and were not compared against the winner`,
      );
    } else if (env.segmentOverrides === "unknown") {
      addReason("SEGMENT_OVERRIDES_UNKNOWN", "review", [env.key]);
    }

    if (env.identityOverrides.status === "not_enumerated") {
      addReason("IDENTITY_OVERRIDES_NOT_ENUMERATED", "review", [env.key]);
      unverified.push(`Identity overrides were not enumerated in ${env.key}`);
    } else if (env.identityOverrides.count > 0) {
      addReason("IDENTITY_OVERRIDES_PRESENT", "review", [
        `${env.key}:${env.identityOverrides.count}`,
      ]);
    }
  }

  // 8. Dependencies (RDY-13)
  if (input.dependencies.status === "dependents_present") {
    addReason("DEPENDENTS_PRESENT", "review", input.dependencies.dependents);
  } else if (input.dependencies.status === "unknown") {
    addReason("DEPENDENCIES_UNKNOWN", "review");
    unverified.push("Feature dependencies could not be inspected");
  }

  // Sort block-first, then lexicographically by code
  const reasons = [...reasonsMap.values()].sort((a, b) => {
    if (a.severity !== b.severity) {
      return a.severity === "block" ? -1 : 1;
    }
    return a.code.localeCompare(b.code);
  });

  const hasBlock = reasons.some((r) => r.severity === "block");
  const hasUnackedReview = reasons.some(
    (r) => r.severity === "review" && !r.acknowledged,
  );
  const hasReview = reasons.some((r) => r.severity === "review");

  const decision: Decision = hasBlock
    ? "BLOCKED"
    : hasUnackedReview
      ? "NEEDS_REVIEW"
      : hasReview
        ? "READY_AFTER_MANUAL_REVIEW"
        : "READY_FOR_CODEMOD";

  const notes: string[] = [
    `Verified scope: ${input.code.ref}@${input.code.commit}${input.code.dirty ? " (dirty)" : ""}`,
  ];
  if (input.experiment.asOf) {
    notes.push(
      `Experiment results as_of: ${input.experiment.asOf} (is_final=${Boolean(input.experiment.isFinal)})`,
    );
  }
  if (input.health === "not_checked") {
    notes.push("Feature Health: not_checked");
  }
  if (input.code.repoDynamicFindings.length > 0) {
    notes.push(
      `Known limitation (unresolved_dynamic_flag_access): ${input.code.repoDynamicFindings.length} dynamic flag read(s) across repository`,
    );
  }
  notes.push(
    "Status indicates codemod readiness only; other repositories/clients were not scanned.",
  );

  return {
    decision,
    reasons,
    unverified: [...new Set(unverified)],
    notes,
  };
}
