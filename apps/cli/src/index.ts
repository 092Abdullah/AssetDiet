#!/usr/bin/env node
/**
 * AssetDiet Standalone Developer CLI
 */

import { Command } from "commander";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

import {
  createContext,
  safeResolve,
  loadConfigFromFile,
  type OptimizationPolicy,
} from "@assetdiet/core";
import { scanRepository } from "@assetdiet/scanner";
import { buildAssetGraph } from "@assetdiet/asset-graph";
import { createOptimizationPlan } from "@assetdiet/planner";
import { optimizeImage } from "@assetdiet/optimizer-images";
import { optimizeSvg } from "@assetdiet/optimizer-svg";
import { optimizeVideo } from "@assetdiet/optimizer-video";
import { optimize3D } from "@assetdiet/optimizer-3d";
import {
  rollbackTransaction,
  beginTransaction,
  stageFileModification,
  stageFileDeletion,
  commitTransaction,
} from "@assetdiet/transactions";
import {
  analyzeReferences,
  migrateReferences,
} from "@assetdiet/reference-analyzer";
import { generateMarkdownReport, type ReportData } from "@assetdiet/reporting";

// Ensure low-level stream close EIO race conditions never crash the process
process.on("uncaughtException", (err: any) => {
  if (err && err.code === "EIO" && err.syscall === "close") {
    return;
  }
  console.error("Uncaught error:", err);
  process.exit(1);
});

function getPackageVersion(): string {
  // Derive version at runtime from the nearest package.json (falls back to 0.1.4).
  try {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const candidates = [
      path.resolve(dir, "../package.json"),
      path.resolve(dir, "../../packages/assetdiet-mcp/package.json"),
      path.resolve(dir, "../../../packages/assetdiet-mcp/package.json"),
    ];
    for (const p of candidates) {
      try {
        const pkg = JSON.parse(fs.readFileSync(p, "utf8"));
        if (
          pkg &&
          typeof pkg.version === "string" &&
          String(pkg.name || "").includes("assetdiet")
        ) {
          return pkg.version;
        }
      } catch {
        // try next
      }
    }
  } catch {
    // ignore
  }
  return "0.1.4";
}

const PACKAGE_VERSION = getPackageVersion();

const program = new Command();

program
  .name("assetdiet")
  .description(
    "AssetDiet: Full-repository asset intelligence and optimization toolkit",
  )
  .version(PACKAGE_VERSION);

// scan
program
  .command("scan [targetPath]")
  .description("Inventory repository assets")
  .option("--json", "Output results as JSON")
  .action(async (targetPath = ".", options) => {
    const root = path.resolve(targetPath);
    const fileConfig = loadConfigFromFile(root);
    const ctx = createContext({
      root,
      ...(fileConfig ? { config: fileConfig } : {}),
    });
    const result = await scanRepository(ctx);

    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`\n📦 Scanned ${result.rootPath}`);
      console.log(`Total assets found: ${result.assets.length}\n`);
      for (const asset of result.assets.slice(0, 30)) {
        console.log(
          `  [${asset.type.toUpperCase()}] ${asset.relativePath} (${(asset.sizeBytes / 1024).toFixed(1)} KB)`,
        );
      }
      if (result.assets.length > 30) {
        console.log(`  ...and ${result.assets.length - 30} more`);
      }
    }
  });

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

// audit
program
  .command("audit [targetPath]")
  .description(
    "Audit repository assets for optimization opportunities (read-only)",
  )
  .option(
    "-p, --policy <policy>",
    "Policy: audit, safe, balanced, aggressive (overrides config file; defaults to config or safe)",
  )
  .option("--summary", "Output a concise scorecard summary", false)
  .option("--json", "Output results as JSON", false)
  .option(
    "--top <n>",
    "Number of top opportunities and duplicate groups to show in human output (default: 15 / 5)",
    "15",
  )
  .action(async (targetPath = ".", options) => {
    const root = path.resolve(targetPath);
    const fileConfig = loadConfigFromFile(root);
    const effectivePolicy =
      (options.policy as OptimizationPolicy | undefined) ??
      fileConfig?.policy ??
      "safe";
    const ctx = createContext({
      root,
      ...(fileConfig ? { config: fileConfig } : {}),
      policy: effectivePolicy,
      dryRun: true,
      onProgress: (msg) => {
        if (!options.json) {
          process.stderr.write(`  [audit] ${msg}\r`);
        }
      },
    });
    const scan = await scanRepository(ctx);
    if (!options.json) {
      process.stderr.write("                                        \r");
    }
    const graph = buildAssetGraph(scan);
    const plan = createOptimizationPlan(graph, effectivePolicy, true);

    const totalAssetBytes = scan.assets.reduce(
      (acc, a) => acc + a.sizeBytes,
      0,
    );
    const totalSavingsBytes = plan.estimatedTotalSavingsBytes;
    const savingsPercent =
      totalAssetBytes > 0
        ? ((totalSavingsBytes / totalAssetBytes) * 100).toFixed(1)
        : "0";

    const duplicateFileCount = graph.duplicateGroups.reduce(
      (acc, g) => acc + g.assets.length,
      0,
    );
    const duplicateRecoverableBytes = graph.duplicateGroups.reduce((acc, g) => {
      const singleSize = g.assets[0]?.sizeBytes ?? 0;
      return acc + singleSize * Math.max(0, g.assets.length - 1);
    }, 0);

    if (options.json) {
      console.log(
        JSON.stringify(
          {
            summary: {
              root,
              policy: effectivePolicy,
              totalAssets: scan.assets.length,
              totalAssetBytes,
              opportunitiesFound: plan.totalTasks,
              estimatedSavingsBytes: totalSavingsBytes,
              estimatedSavingsPercentage: parseFloat(savingsPercent),
              duplicateGroups: graph.duplicateGroups.length,
              duplicateFiles: duplicateFileCount,
              duplicateRecoverableBytes,
            },
            plan,
            duplicates: graph.duplicateGroups,
          },
          null,
          2,
        ),
      );
      return;
    }

    if (options.summary) {
      console.log(`\n🥗 AssetDiet Audit Summary (${effectivePolicy})`);
      console.log(`  Target:        ${root}`);
      console.log(
        `  Total Media:   ${scan.assets.length} assets (${formatBytes(totalAssetBytes)})`,
      );
      console.log(`  Opportunities: ${plan.totalTasks} files`);
      console.log(
        `  Est. Savings:  -${formatBytes(totalSavingsBytes)} (-${savingsPercent}%)`,
      );
      if (graph.duplicateGroups.length > 0) {
        console.log(
          `  Duplicates:    ${graph.duplicateGroups.length} groups (${duplicateFileCount} files, -${formatBytes(duplicateRecoverableBytes)} recoverable)`,
        );
      }
      console.log();
      return;
    }

    // Default Human Output — High-signal, screenshot-ready, clear columns
    console.log(`\n🥗 AssetDiet Audit Report`);
    console.log(
      `─────────────────────────────────────────────────────────────────────`,
    );
    console.log(
      `Policy:        ${effectivePolicy} (read-only audit, 0 files modified)`,
    );
    console.log(`Target:        ${root}`);
    console.log(
      `Inventory:     ${scan.assets.length} assets (${formatBytes(totalAssetBytes)}) across project`,
    );
    console.log(
      `Opportunities: ${plan.totalTasks} optimizable files | Est. Savings: -${formatBytes(totalSavingsBytes)} (-${savingsPercent}%)`,
    );
    if (graph.duplicateGroups.length > 0) {
      console.log(
        `Duplicates:    ${graph.duplicateGroups.length} duplicate groups (${duplicateFileCount} files, -${formatBytes(duplicateRecoverableBytes)} recoverable)`,
      );
    }
    console.log(
      `─────────────────────────────────────────────────────────────────────\n`,
    );

    const topN = Math.max(1, parseInt(options.top, 10) || 15);
    const topDuplicates = Math.min(5, Math.max(1, Math.floor(topN / 3)));

    if (plan.tasks.length > 0) {
      console.log(`Top Optimization Opportunities:`);
      for (const task of plan.tasks.slice(0, topN)) {
        const rel = path.relative(root, task.assetPath).replace(/\\/g, "/");
        const estSavings = formatBytes(task.estimatedSavingsBytes);
        console.log(
          `  • ${rel.padEnd(38)} -${estSavings.padStart(8)}  [${task.assetType.toUpperCase()}] ${task.reason}`,
        );
      }
      if (plan.tasks.length > topN) {
        console.log(
          `    ...and ${plan.tasks.length - topN} more opportunities`,
        );
      }
      console.log();
    } else {
      console.log(
        `✨ All discovered assets are already optimal under the '${effectivePolicy}' policy!\n`,
      );
    }

    if (graph.duplicateGroups.length > 0) {
      console.log(`Duplicate Assets Detected (Exact Byte Copies):`);
      for (const [idx, group] of graph.duplicateGroups
        .slice(0, topDuplicates)
        .entries()) {
        const firstAsset = group.assets[0];
        const sz = firstAsset ? formatBytes(firstAsset.sizeBytes) : "";
        console.log(
          `  Group #${idx + 1} (${group.assets.length} copies, ${sz} each):`,
        );
        for (const a of group.assets) {
          console.log(`    ↳ ${a.relativePath}`);
        }
      }
      if (graph.duplicateGroups.length > topDuplicates) {
        console.log(
          `    ...and ${graph.duplicateGroups.length - topDuplicates} more duplicate groups`,
        );
      }
      console.log();
    }

    console.log(`Next Actions:`);
    console.log(
      `  • Apply optimizations: assetdiet optimize . --policy ${effectivePolicy}`,
    );
    console.log(
      `  • Ask your AI assistant: "Run AssetDiet audit and apply safe optimizations"`,
    );
    console.log(
      `  • 100% reversible: every pass is backed by atomic backups & rollback journal.\n`,
    );
  });

// optimize
program
  .command("optimize [targetPath]")
  .description("Run optimization plan on repository assets")
  .option(
    "-p, --policy <policy>",
    "Policy: safe, balanced, aggressive (overrides config file, default: safe)",
  )
  .option("--dry-run", "Simulate changes without writing files", false)
  .option("--summary", "Output a concise scorecard summary", false)
  .option("--json", "Output results as structured JSON", false)
  .action(async (targetPath = ".", options) => {
    const root = path.resolve(targetPath);
    const fileConfig = loadConfigFromFile(root);
    const effectivePolicy =
      (options.policy as OptimizationPolicy | undefined) ??
      fileConfig?.policy ??
      "safe";
    const isAudit = effectivePolicy === "audit";
    const isDry = options.dryRun || isAudit;
    const jsonMode = !!options.json;
    const taskResults: Array<{
      path: string;
      type: string;
      action: string;
      originalSizeBytes?: number;
      optimizedSizeBytes?: number;
      savedBytes: number;
      savedPercentage?: number;
      status:
        "optimized" | "skipped" | "converted" | "deduplicated" | "simulated";
      reason?: string;
    }> = [];

    const ctx = createContext({
      root,
      ...(fileConfig ? { config: fileConfig } : {}),
      policy: effectivePolicy,
      dryRun: isDry,
    });
    const scan = await scanRepository(ctx);
    const graph = buildAssetGraph(scan);
    const plan = createOptimizationPlan(graph, effectivePolicy, isDry);

    // Run reference analysis so duplicate handling can detect active code references
    await analyzeReferences(root, scan.assets);

    if (!jsonMode) {
      console.log(
        `\n⚡ Running AssetDiet Optimization on ${root} (${isDry ? "DRY RUN" : "APPLYING"})`,
      );
      console.log(`Tasks to execute: ${plan.totalTasks}\n`);
    }

    const tx = isDry ? null : await beginTransaction(root, ctx.runId);
    let savedBytesTotal = 0;

    for (let taskIndex = 0; taskIndex < plan.tasks.length; taskIndex++) {
      const task = plan.tasks[taskIndex]!;
      if (task.action === "remove-duplicate") {
        const matchingAsset = scan.assets.find(
          (a) => a.path === task.assetPath,
        );
        const hasCodeReferences =
          matchingAsset &&
          (matchingAsset.isUnreferenced === false ||
            matchingAsset.references.length > 0);

        if (isDry) {
          const rel = path.relative(root, task.assetPath).replace(/\\/g, "/");
          const status = hasCodeReferences ? "simulated" : "deduplicated";
          const reason = hasCodeReferences
            ? "duplicate has active code references; would preserve and compress"
            : "exact duplicate removed, 0 code references";
          taskResults.push({
            path: rel,
            type: task.assetType,
            action: task.action,
            savedBytes: task.estimatedSavingsBytes,
            status,
            reason,
          });
          if (!jsonMode) {
            if (hasCodeReferences) {
              console.log(
                `  [SIMULATED] ${rel}: -${formatBytes(task.estimatedSavingsBytes)} (${reason})`,
              );
            } else {
              console.log(
                `  [SIMULATED DEDUPLICATION] ${rel}: -${formatBytes(task.estimatedSavingsBytes)} (${reason})`,
              );
            }
          }
          savedBytesTotal += task.estimatedSavingsBytes;
          continue;
        }

        if (hasCodeReferences) {
          // If the file has active code references, DO NOT delete it in safe policy.
          // Instead, compress it in-place and preserve the filename so code imports never break!
          process.stderr.write(
            `  ⏳ Compressing referenced duplicate [${task.assetType.toUpperCase()}] ${path.relative(root, task.assetPath)}...\r`,
          );
          if (tx) {
            await stageFileModification(tx, task.assetPath);
          }
          if (task.assetType === "image") {
            const res = await optimizeImage(
              task.assetPath,
              task.assetPath,
              {},
              effectivePolicy,
            );
            process.stderr.write(
              "                                                                                \r",
            );
            if (!res.skipped) {
              console.log(
                `  [OPTIMIZED] ${path.relative(root, task.assetPath)}: ${formatBytes(res.originalSizeBytes)} -> ${formatBytes(res.optimizedSizeBytes)} (-${res.savedPercentage}%) (duplicate preserved due to active code references)`,
              );
              savedBytesTotal += res.savedBytes;
            } else {
              console.log(
                `  [SKIPPED] ${path.relative(root, task.assetPath)}: preserved (active code references)`,
              );
            }
          } else if (task.assetType === "svg") {
            const res = await optimizeSvg(
              task.assetPath,
              task.assetPath,
              {},
              effectivePolicy,
            );
            process.stderr.write(
              "                                                                                \r",
            );
            if (!res.skipped) {
              console.log(
                `  [OPTIMIZED] ${path.relative(root, task.assetPath)}: ${formatBytes(res.originalSizeBytes)} -> ${formatBytes(res.optimizedSizeBytes)} (-${res.savedPercentage}%) (duplicate preserved due to active code references)`,
              );
              savedBytesTotal += res.savedBytes;
            } else {
              console.log(
                `  [SKIPPED] ${path.relative(root, task.assetPath)}: preserved (active code references)`,
              );
            }
          }
          continue;
        }

        // 0 code references: Safe to deduplicate!
        if (tx) {
          await stageFileDeletion(tx, task.assetPath);
        }
        await fs.promises.unlink(task.assetPath);
        process.stderr.write(
          "                                                                                \r",
        );
        console.log(
          `  [DEDUPLICATED] ${path.relative(root, task.assetPath)}: -${formatBytes(task.estimatedSavingsBytes)} (exact duplicate removed, 0 code references)`,
        );
        savedBytesTotal += task.estimatedSavingsBytes;
        continue;
      }

      if (isDry) {
        const rel = path.relative(root, task.assetPath).replace(/\\/g, "/");
        taskResults.push({
          path: rel,
          type: task.assetType,
          action: task.action,
          savedBytes: task.estimatedSavingsBytes,
          status: "simulated",
          reason: task.reason,
        });
        if (!jsonMode) {
          console.log(
            `  [SIMULATED] ${rel}: -${formatBytes(task.estimatedSavingsBytes)}`,
          );
        }
        savedBytesTotal += task.estimatedSavingsBytes;
        continue;
      }

      if (tx) {
        await stageFileModification(tx, task.assetPath);
      }

      process.stderr.write(
        `  ⏳ [${taskIndex + 1}/${plan.tasks.length}] Processing [${task.assetType.toUpperCase()}] ${path.relative(root, task.assetPath)}...\r`,
      );

      try {
        if (task.assetType === "image") {
          const isConvert =
            task.action === "convert-format" &&
            (effectivePolicy === "balanced" ||
              effectivePolicy === "aggressive");
          const targetExt = isConvert ? ".webp" : path.extname(task.assetPath);
          const targetPath = isConvert
            ? task.assetPath.slice(0, -path.extname(task.assetPath).length) +
              targetExt
            : task.assetPath;

          if (tx && isConvert && targetPath !== task.assetPath) {
            await stageFileModification(tx, task.assetPath, targetPath);
          }

          const res = await optimizeImage(
            task.assetPath,
            targetPath,
            isConvert ? { format: "webp" } : {},
            effectivePolicy,
          );
          process.stderr.write(
            "                                                                                \r",
          );
          if (!res.skipped && res.savedBytes > 0) {
            if (isConvert && targetPath !== task.assetPath) {
              const migResult = await migrateReferences(
                root,
                task.assetPath,
                targetPath,
              );
              if (tx && migResult.changes.length > 0) {
                const uniqueFiles = new Set(
                  migResult.changes.map((c) => c.sourceFile),
                );
                for (const updated of uniqueFiles) {
                  await stageFileModification(tx, updated);
                }
              }
              await fs.promises.unlink(task.assetPath);
              console.log(
                `  [CONVERTED] ${path.relative(root, task.assetPath)} -> ${path.relative(root, targetPath)}: ${formatBytes(res.originalSizeBytes)} -> ${formatBytes(res.optimizedSizeBytes)} (-${res.savedPercentage}%)` +
                  (migResult.totalOccurrences > 0
                    ? ` (${migResult.totalOccurrences} code references migrated)`
                    : ""),
              );
            } else {
              console.log(
                `  [OPTIMIZED] ${path.relative(root, task.assetPath)}: ${formatBytes(res.originalSizeBytes)} -> ${formatBytes(res.optimizedSizeBytes)} (-${res.savedPercentage}%)`,
              );
            }
            savedBytesTotal += res.savedBytes;
          } else {
            console.log(
              `  [SKIPPED] ${path.relative(root, task.assetPath)}: ${res.reason ?? "already optimal"}`,
            );
          }
        } else if (task.assetType === "svg") {
          const res = await optimizeSvg(
            task.assetPath,
            task.assetPath,
            {},
            effectivePolicy,
          );
          process.stderr.write(
            "                                                                                \r",
          );
          if (!res.skipped) {
            console.log(
              `  [OPTIMIZED] ${path.relative(root, task.assetPath)}: ${formatBytes(res.originalSizeBytes)} -> ${formatBytes(res.optimizedSizeBytes)} (-${res.savedPercentage}%)`,
            );
            savedBytesTotal += res.savedBytes;
          } else {
            console.log(
              `  [SKIPPED] ${path.relative(root, task.assetPath)}: ${res.reason ?? "already optimal"}`,
            );
          }
        } else if (task.assetType === "video") {
          const res = await optimizeVideo(
            task.assetPath,
            task.assetPath,
            {},
            effectivePolicy,
          );
          process.stderr.write(
            "                                                                                \r",
          );
          if (!res.skipped) {
            console.log(
              `  [OPTIMIZED] ${path.relative(root, task.assetPath)}: ${formatBytes(res.originalSizeBytes)} -> ${formatBytes(res.optimizedSizeBytes)} (-${res.savedPercentage}%)`,
            );
            savedBytesTotal += res.savedBytes;
          } else {
            console.log(
              `  [SKIPPED] ${path.relative(root, task.assetPath)}: ${res.reason ?? "already optimal"}`,
            );
          }
        } else if (task.assetType === "3d") {
          const res = await optimize3D(
            task.assetPath,
            task.assetPath,
            {},
            effectivePolicy,
          );
          process.stderr.write(
            "                                                                                \r",
          );
          if (!res.skipped) {
            console.log(
              `  [OPTIMIZED] ${path.relative(root, task.assetPath)}: ${formatBytes(res.originalSizeBytes)} -> ${formatBytes(res.optimizedSizeBytes)} (-${res.savedPercentage}%)`,
            );
            savedBytesTotal += res.savedBytes;
          } else {
            console.log(
              `  [SKIPPED] ${path.relative(root, task.assetPath)}: ${res.reason ?? "already optimal"}`,
            );
          }
        }
      } catch (err: any) {
        process.stderr.write(
          "                                                                                \r",
        );
        console.error(
          `  [ERROR] ${path.relative(root, task.assetPath)}: ${err.message}`,
        );
      }
    }

    if (tx) {
      await commitTransaction(tx);
    }

    if (jsonMode) {
      const savingsPct =
        plan.estimatedTotalSavingsBytes > 0 &&
        scan.assets.reduce((a, b) => a + b.sizeBytes, 0) > 0
          ? parseFloat(
              (
                (savedBytesTotal /
                  scan.assets.reduce((a, b) => a + b.sizeBytes, 0)) *
                100
              ).toFixed(1),
            )
          : 0;
      const output = {
        summary: {
          root,
          policy: effectivePolicy,
          dryRun: isDry,
          totalTasks: plan.totalTasks,
          totalSavedBytes: savedBytesTotal,
          savingsPercentage: savingsPct,
          runId: !isDry && tx ? ctx.runId : undefined,
        },
        tasks:
          taskResults.length > 0
            ? taskResults
            : plan.tasks.map((t) => ({
                path: path.relative(root, t.assetPath).replace(/\\/g, "/"),
                type: t.assetType,
                action: t.action,
                savedBytes: t.estimatedSavingsBytes,
                status: isDry ? "simulated" : "unknown",
                reason: t.reason,
              })),
        rollback:
          !isDry && tx
            ? {
                runId: ctx.runId,
                command: `assetdiet restore --run ${ctx.runId} --path ${root}`,
              }
            : undefined,
      };
      console.log(JSON.stringify(output, null, 2));
    } else {
      console.log(`\n✅ Optimization complete.`);
      console.log(`Total saved: -${formatBytes(savedBytesTotal)}`);
      if (!isDry && tx) {
        console.log(`Run ID: ${ctx.runId}`);
        console.log(
          `To rollback: assetdiet restore --run ${ctx.runId} --path ${root}`,
        );
      }
      console.log();
    }
  });

// restore
program
  .command("restore")
  .description("Restore assets from a previous optimization run")
  .requiredOption("-r, --run <runId>", "Run ID to restore")
  .option("-p, --path <targetPath>", "Workspace root path", ".")
  .action(async (options) => {
    const root = path.resolve(options.path);
    try {
      const result = await rollbackTransaction(root, options.run);
      console.log(`\n🔄 Successfully restored run ${options.run}`);
      console.log(`Files restored: ${result.restoredCount}`);
      console.log(`Files deleted (new outputs): ${result.deletedCount}`);
      console.log(`Status: ${result.status}`);
    } catch (err: any) {
      console.error(`\n❌ Restore failed: ${err.message}`);
      process.exit(1);
    }
    console.log();
  });

// report (optional, for completeness)
program
  .command("report")
  .description("Generate a markdown report for the last run (placeholder)")
  .action(() => {
    console.log(
      "Report generation is available via the MCP tool assetdiet_report.",
    );
  });

program.parse();
