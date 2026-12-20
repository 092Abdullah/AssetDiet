#!/usr/bin/env node
/**
 * AssetDiet CLI & MCP Server
 * Unified developer CLI and AI Coding Assistant MCP server.
 */

import { Command } from "commander";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

import { createContext, type OptimizationPolicy } from "@assetdiet/core";
import { scanRepository } from "@assetdiet/scanner";
import { buildAssetGraph } from "@assetdiet/asset-graph";
import { createOptimizationPlan } from "@assetdiet/planner";
import { optimizeImage } from "@assetdiet/optimizer-images";
import { optimizeSvg } from "@assetdiet/optimizer-svg";
import { optimizeVideo } from "@assetdiet/optimizer-video";
import { optimize3D } from "@assetdiet/optimizer-3d";
import {
  analyzeReferences,
  migrateReferences,
} from "@assetdiet/reference-analyzer";
import {
  beginTransaction,
  stageFileModification,
  stageFileDeletion,
  commitTransaction,
  rollbackTransaction,
} from "@assetdiet/transactions";

import { runSetup, type SetupOptions } from "./setup.js";
import { runDoctor } from "./doctor.js";
import { runUninstall } from "./uninstall.js";
import { startMcpServer } from "./mcp.js";

/**
 * Derive package version at runtime from the nearest package.json.
 * Falls back to the last known release version to avoid drift after bumps.
 */
function getPackageVersion(): string {
  try {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const candidates = [
      path.resolve(dir, "../package.json"),
      path.resolve(dir, "../../package.json"),
      path.resolve(dir, "../../../package.json"),
    ];
    for (const candidate of candidates) {
      try {
        const pkg = JSON.parse(fs.readFileSync(candidate, "utf8"));
        if (pkg && typeof pkg.version === "string" && String(pkg.name || "").includes("assetdiet")) {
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

// Ensure low-level stream close EIO race conditions never crash the process
process.on("uncaughtException", (err: any) => {
  if (err && err.code === "EIO" && err.syscall === "close") {
    return;
  }
  console.error("Uncaught error:", err);
  process.exit(1);
});

const program = new Command();

program
  .name("assetdiet")
  .description(
    "AssetDiet: Full-repository asset intelligence, optimization and MCP server for AI coding assistants",
  )
  .version(PACKAGE_VERSION);

// 1. setup
program
  .command("setup")
  .description(
    "Configure AssetDiet MCP integration for Cursor, Claude Desktop, Claude Code, Windsurf, or Codex",
  )
  .option(
    "-c, --client <client>",
    "Target client: cursor, claude-desktop, claude-code, windsurf, codex, all",
    "all",
  )
  .option(
    "--project [dir]",
    "Configure project-level MCP settings instead of global/user settings",
  )
  .option("--dry-run", "Show proposed changes without writing files", false)
  .option(
    "-y, --yes",
    "Automatically approve non-destructive configuration changes",
    false,
  )
  .option("--json", "Output results as JSON", false)
  .action(async (options) => {
    try {
      const setupOpts: SetupOptions = {
        dryRun: Boolean(options.dryRun),
        yes: Boolean(options.yes),
        json: Boolean(options.json),
        version: PACKAGE_VERSION,
      };
      if (typeof options.client === "string") {
        setupOpts.client = options.client;
      }
      if (typeof options.project === "string") {
        setupOpts.project = path.resolve(options.project);
      } else if (options.project) {
        setupOpts.project = process.cwd();
      }

      const result = await runSetup(setupOpts);

      if (options.json) {
        console.log(JSON.stringify(result, null, 2));
        return;
      }

      console.log("\n🥗 AssetDiet MCP Setup\n");

      for (const prop of result.proposals) {
        console.log(`• ${prop.clientName}:`);
        console.log(`  Path: ${prop.configPath}`);
        if (prop.alreadyConfigured) {
          console.log(
            "  Status: Already configured with latest AssetDiet registration.",
          );
        } else if (prop.action === "skip") {
          console.log("  Status: Skipped (no changes required).");
        } else {
          console.log(
            `  Action: ${prop.action === "update" ? "Update existing registration" : "Add new registration"}`,
          );
          console.log(
            `  Proposal:\n${JSON.stringify(prop.proposedRegistration, null, 4).replace(/^/gm, "    ")}`,
          );
        }
        console.log();
      }

      if (result.dryRun) {
        console.log("🔍 Dry run complete. No files were modified.");
        console.log(
          'Run "assetdiet setup --yes" or run without --dry-run to apply changes.',
        );
        return;
      }

      if (result.applied.length > 0) {
        console.log("✅ Configuration successfully updated for:");
        for (const app of result.applied) {
          console.log(`  - ${app.clientId} -> ${app.configPath}`);
          if (app.backupPath) {
            console.log(`    (Backup saved to: ${app.backupPath})`);
          }
        }
        console.log("\nRestart instructions:");
        for (const prop of result.proposals.filter((p) =>
          result.applied.some((a) => a.clientId === p.clientId),
        )) {
          console.log(`  - ${prop.clientName}: ${prop.restartInstructions}`);
        }
      } else if (result.proposals.every((p) => p.alreadyConfigured)) {
        console.log("✅ All detected clients are already up to date.");
      }

      if (result.errors.length > 0) {
        console.error("\n⚠️ Errors encountered during setup:");
        for (const err of result.errors) {
          console.error(`  - ${err.clientId}: ${err.error}`);
        }
      }
    } catch (err) {
      console.error(`\n❌ Setup failed: ${(err as Error).message}`);
      process.exit(1);
    }
  });

// 2. doctor
program
  .command("doctor")
  .description(
    "Run health checks on installed engines, dependencies, and coding assistant configurations",
  )
  .option("--json", "Output report as JSON", false)
  .action(async (options) => {
    try {
      const report = await runDoctor(PACKAGE_VERSION);

      if (options.json) {
        console.log(JSON.stringify(report, null, 2));
        return;
      }

      console.log(`\n🩺 AssetDiet Doctor v${report.version}`);
      console.log(
        `System: ${report.system.platform} (${report.system.arch}) | Node: ${report.system.nodeVersion} | npm: ${report.system.npmVersion}`,
      );
      console.log(`Installation Source: ${report.installSource}\n`);

      console.log("Checks:");
      for (const check of report.checks) {
        const icon =
          check.status === "ok" ? "✓" : check.status === "warn" ? "⚠" : "✗";
        console.log(
          `  ${icon} [${check.category.toUpperCase()}] ${check.name}: ${check.message}`,
        );
        if (check.remediation) {
          console.log(`    ↳ Remediation: ${check.remediation}`);
        }
      }

      console.log(
        `\nStatus: ${report.overallStatus === "healthy" ? "✅ All systems healthy" : report.overallStatus === "warnings_found" ? "⚠️ Warnings found (optional engines or unconfigured clients)" : "❌ Errors detected"}`,
      );

      if (report.remediations.length > 0) {
        console.log("\nRecommended actions:");
        for (const rem of report.remediations) {
          console.log(`  • ${rem}`);
        }
      }
      console.log();
    } catch (err) {
      console.error(`\n❌ Doctor failed: ${(err as Error).message}`);
      process.exit(1);
    }
  });

// 3. uninstall
program
  .command("uninstall")
  .description(
    "Safely remove AssetDiet MCP server registrations from coding assistant configs",
  )
  .option(
    "-c, --client <client>",
    "Target client: cursor, claude-desktop, claude-code, windsurf, codex, all",
    "all",
  )
  .option("-y, --yes", "Automatically confirm removal", false)
  .option("--json", "Output results as JSON", false)
  .action(async (options) => {
    try {
      const result = await runUninstall({
        client: options.client,
        yes: options.yes,
        json: options.json,
      });

      if (options.json) {
        console.log(JSON.stringify(result, null, 2));
        return;
      }

      console.log("\n🗑️ AssetDiet MCP Uninstaller\n");
      if (result.removed.length > 0) {
        console.log("✅ Successfully removed AssetDiet from:");
        for (const rem of result.removed) {
          console.log(`  - ${rem.clientName} (${rem.configPath})`);
          console.log(`    (Backup saved to: ${rem.backupPath})`);
        }
      } else {
        console.log("No active AssetDiet registrations found to remove.");
      }

      if (result.skipped.length > 0) {
        console.log("\nSkipped:");
        for (const skip of result.skipped) {
          console.log(`  - ${skip.clientName}: ${skip.reason}`);
        }
      }

      if (result.errors.length > 0) {
        console.error("\n⚠️ Errors:");
        for (const err of result.errors) {
          console.error(`  - ${err.clientId}: ${err.error}`);
        }
      }
      console.log();
    } catch (err) {
      console.error(`\n❌ Uninstall failed: ${(err as Error).message}`);
      process.exit(1);
    }
  });

// 4. mcp
program
  .command("mcp")
  .description(
    "Launch the stdio Model Context Protocol (MCP) server for AI coding assistants",
  )
  .action(async () => {
    try {
      await startMcpServer();
    } catch (err) {
      console.error("Fatal MCP Server Error:", err);
      process.exit(1);
    }
  });

// 5. scan
program
  .command("scan [targetPath]")
  .description(
    "Inventory repository assets and extract metadata + content hashes",
  )
  .option("--json", "Output results as JSON")
  .action(async (targetPath = ".", options) => {
    const root = path.resolve(targetPath);
    const ctx = createContext({ root });
    const result = await scanRepository(ctx);

    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`\n📦 Scanned ${root}`);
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

// 6. audit
program
  .command("audit [targetPath]")
  .description(
    "Audit repository assets for optimization opportunities (read-only)",
  )
  .option(
    "-p, --policy <policy>",
    "Policy: audit, safe, balanced, aggressive",
    "safe",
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
    const ctx = createContext({
      root,
      policy: options.policy as OptimizationPolicy,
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
    const plan = createOptimizationPlan(
      graph,
      options.policy as OptimizationPolicy,
      true,
    );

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
              policy: options.policy,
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
      console.log(`\n🥗 AssetDiet Audit Summary (${options.policy})`);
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
      `─────────────────────────────────────────────────────────────────`,
    );
    console.log(
      `Policy:        ${options.policy} (read-only audit, 0 files modified)`,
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
      `─────────────────────────────────────────────────────────────────\n`,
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
        console.log(`    ...and ${plan.tasks.length - topN} more opportunities`);
      }
      console.log();
    } else {
      console.log(
        `✨ All discovered assets are already optimal under the '${options.policy}' policy!\n`,
      );
    }

    if (graph.duplicateGroups.length > 0) {
      console.log(`Duplicate Assets Detected (Exact Byte Copies):`);
      for (const [idx, group] of graph.duplicateGroups.slice(0, topDuplicates).entries()) {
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
      `  • Apply optimizations: assetdiet optimize . --policy ${options.policy}`,
    );
    console.log(
      `  • Ask your AI assistant: "Run AssetDiet audit and apply safe optimizations"`,
    );
    console.log(
      `  • 100% reversible: every pass is backed by atomic backups & rollback journal.\n`,
    );
  });

// 7. optimize
program
  .command("optimize [targetPath]")
  .description(
    "Run optimization plan on repository assets with rollback safety",
  )
  .option("-p, --policy <policy>", "Policy: safe, balanced, aggressive", "safe")
  .option("--dry-run", "Simulate changes without writing files", false)
  .option("--summary", "Output a concise scorecard summary", false)
  .option("--json", "Output results as structured JSON", false)
  .action(async (targetPath = ".", options) => {
    const root = path.resolve(targetPath);
    const isAudit = options.policy === "audit";
    const isDry = options.dryRun || isAudit;

    const ctx = createContext({
      root,
      policy: options.policy as OptimizationPolicy,
      dryRun: isDry,
      onProgress: (msg) => {
        process.stderr.write(`  [scanner] ${msg}\r`);
      },
    });
    const scan = await scanRepository(ctx);
    process.stderr.write("                                        \r");
    const graph = buildAssetGraph(scan);
    const plan = createOptimizationPlan(
      graph,
      options.policy as OptimizationPolicy,
      isDry,
    );

    // Run reference analysis so duplicate handling can detect active code references
    await analyzeReferences(root, scan.assets);

    const taskResults: Array<{
      path: string;
      type: string;
      action: string;
      originalSize: number;
      optimizedSize: number;
      savedBytes: number;
      savedPercentage: number;
      status: string;
      reason?: string;
    }> = [];
    const log = options.json ? () => {} : console.log;

    console.log(
      `\n⚡ Running AssetDiet Optimization on ${root} (${isDry ? "DRY RUN" : "APPLYING"})`,
    );
    console.log(`Tasks to execute: ${plan.totalTasks}\n`);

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
          if (hasCodeReferences) {
            log(
              `  [SIMULATED] ${path.relative(root, task.assetPath)}: -${formatBytes(task.estimatedSavingsBytes)} (duplicate has active code references; would preserve and compress)`,
            );
            taskResults.push({
              path: path.relative(root, task.assetPath),
              type: task.assetType,
              action: task.action,
              originalSize: task.estimatedSavingsBytes, // approx
              optimizedSize: 0,
              savedBytes: task.estimatedSavingsBytes,
              savedPercentage: 100,
              status: "deduplicated",
              reason: "would preserve and compress due to code references",
            });
          } else {
            log(
              `  [SIMULATED DEDUPLICATION] ${path.relative(root, task.assetPath)}: -${formatBytes(task.estimatedSavingsBytes)} (exact duplicate removed, 0 code references)`,
            );
            taskResults.push({
              path: path.relative(root, task.assetPath),
              type: task.assetType,
              action: task.action,
              originalSize: task.estimatedSavingsBytes,
              optimizedSize: 0,
              savedBytes: task.estimatedSavingsBytes,
              savedPercentage: 100,
              status: "deduplicated",
            });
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
              options.policy as OptimizationPolicy,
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
              options.policy as OptimizationPolicy,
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
        console.log(
          `  [SIMULATED] ${path.relative(root, task.assetPath)}: -${formatBytes(task.estimatedSavingsBytes)}`,
        );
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
            (options.policy === "balanced" || options.policy === "aggressive");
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
            options.policy as OptimizationPolicy,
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
            options.policy as OptimizationPolicy,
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
            options.policy as OptimizationPolicy,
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
            options.policy as OptimizationPolicy,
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
      } catch (err) {
        process.stderr.write(
          "                                                                                \r",
        );
        console.error(
          `  [ERROR] ${path.relative(root, task.assetPath)}: ${(err as Error).message}`,
        );
      }
    }

    if (options.json) {
      if (tx) {
        await commitTransaction(tx);
      }
      const totalSaved = savedBytesTotal;
      const totalOriginal = plan.tasks.reduce((acc, t) => acc + (t.originalSizeBytes ?? 0), 0) || 1;
      console.log(JSON.stringify({
        summary: {
          root,
          policy: options.policy,
          dryRun: isDry,
          totalTasks: plan.totalTasks,
          totalSavedBytes: totalSaved,
          savingsPercentage: Number(((totalSaved / totalOriginal) * 100).toFixed(1)),
          runId: tx ? ctx.runId : undefined,
        },
        tasks: taskResults,
        rollback: tx ? { runId: ctx.runId, command: `assetdiet restore --run ${ctx.runId}` } : null,
      }, null, 2));
      return;
    }

    if (options.summary) {
      if (tx) {
        await commitTransaction(tx);
      }
      console.log(`\n🥗 AssetDiet Optimization Summary (${options.policy})`);
      console.log(`  Target:        ${root}`);
      console.log(`  Tasks Run:     ${plan.totalTasks}`);
      console.log(`  Total Saved:   ${formatBytes(savedBytesTotal)}`);
      if (tx) {
        console.log(`  Run ID:        ${ctx.runId}`);
        console.log(`  Rollback:      assetdiet restore --run ${ctx.runId}`);
      }
      console.log();
      return;
    }

    if (tx) {
      await commitTransaction(tx);
      console.log(`\n✅ Optimization complete! Run ID: ${ctx.runId}`);
      console.log(`Total saved: ${formatBytes(savedBytesTotal)}`);
      console.log(`To rollback: assetdiet restore --run ${ctx.runId}`);
    } else {
      console.log(
        `\n✅ Dry run finished. Estimated total savings: ${formatBytes(savedBytesTotal)}`,
      );
    }
  });

// 8. restore
program
  .command("restore")
  .description("Restore assets from a previous optimization run")
  .requiredOption("-r, --run <runId>", "Run ID to restore")
  .option("-p, --path <targetPath>", "Workspace root", ".")
  .action(async (options) => {
    const root = path.resolve(options.path);
    console.log(`\n🔄 Restoring run ${options.run} in ${root}...`);
    try {
      const res = await rollbackTransaction(root, options.run);
      console.log(
        `✅ Rollback successful: ${res.restoredCount} file(s) restored, ${res.deletedCount} temporary file(s) removed.`,
      );
    } catch (err) {
      console.error(`❌ Rollback failed: ${(err as Error).message}`);
      process.exit(1);
    }
  });

// Default action: if no args, show help
if (process.argv.length <= 2) {
  program.outputHelp();
} else {
  program.parse(process.argv);
}
