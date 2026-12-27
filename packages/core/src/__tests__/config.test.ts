import { describe, it, expect } from "vitest";
import { parseConfig, defaultConfig } from "../config.js";

describe("parseConfig", () => {
  it("returns defaults for empty object", () => {
    const cfg = parseConfig({});
    expect(cfg.policy).toBe("safe");
    expect(cfg.images.quality).toBe(85);
    expect(cfg.limits.concurrency).toBe(4);
    expect(cfg.fonts.subsetting).toBe(false);
  });

  it("accepts valid overrides", () => {
    const cfg = parseConfig({ policy: "aggressive", images: { quality: 70 } });
    expect(cfg.policy).toBe("aggressive");
    expect(cfg.images.quality).toBe(70);
  });

  it("throws on invalid policy", () => {
    expect(() => parseConfig({ policy: "nuclear" })).toThrow();
  });

  it("throws on quality out of range", () => {
    expect(() => parseConfig({ images: { quality: 200 } })).toThrow();
  });
});

describe("defaultConfig", () => {
  it("has safe policy", () => {
    expect(defaultConfig().policy).toBe("safe");
  });
  it("excludes node_modules", () => {
    expect(defaultConfig().exclude).toContain("node_modules");
  });
});

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { loadConfigFromFile } from "../config.js";

describe("loadConfigFromFile", () => {
  it("returns null when no config file", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assetdiet-"));
    expect(loadConfigFromFile(tmp)).toBeNull();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("loads valid config file", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assetdiet-"));
    const cfgPath = path.join(tmp, "assetdiet.config.json");
    fs.writeFileSync(
      cfgPath,
      JSON.stringify({ policy: "balanced", limits: { concurrency: 2 } }),
    );
    const loaded = loadConfigFromFile(tmp);
    expect(loaded).not.toBeNull();
    expect(loaded!.policy).toBe("balanced");
    expect(loaded!.limits.concurrency).toBe(2);
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("returns null and warns on invalid JSON", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assetdiet-"));
    const cfgPath = path.join(tmp, "assetdiet.config.json");
    fs.writeFileSync(cfgPath, "{ invalid json");
    // Capture stderr
    const orig = process.stderr.write;
    let warned = false;
    process.stderr.write = (chunk: any) => {
      if (String(chunk).includes("Failed to load")) warned = true;
      return true;
    };
    expect(loadConfigFromFile(tmp)).toBeNull();
    expect(warned).toBe(true);
    process.stderr.write = orig;
    fs.rmSync(tmp, { recursive: true, force: true });
  });
});
