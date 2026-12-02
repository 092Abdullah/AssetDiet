<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/assetdiet-hero.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/assetdiet-hero.svg" />
  <img src="docs/assets/assetdiet-hero.svg" alt="AssetDiet — Asset intelligence for AI coding agents" width="960" />
</picture>

<br /><br />

# AssetDiet

**Asset intelligence for AI coding agents — audit, optimize, and roll back media safely.**

[![npm](https://img.shields.io/npm/v/assetdiet-mcp.svg?color=C4F269&labelColor=151719)](https://www.npmjs.com/package/assetdiet-mcp)
[![CI](https://github.com/092Abdullah/AssetDiet/actions/workflows/ci.yml/badge.svg)](https://github.com/092Abdullah/AssetDiet/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-C4F269.svg?labelColor=151719)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20.0.0-F6F7F2.svg?labelColor=151719)](package.json)
[![MCP Tools](https://img.shields.io/badge/MCP-16_Tools-8B83FF.svg?labelColor=151719)](docs/mcp-tools.md)
[![Privacy](https://img.shields.io/badge/Privacy-100%25_Local-C4F269.svg?labelColor=151719)](docs/security.md)

[One-Command Setup](#-one-command-setup) · [Try With Your Agent](#-try-this-with-your-agent) · [Code Migration](#-beyond-files-codebase-reference-migration) · [Supported Formats](#-supported-asset-formats) · [Safety & Rollback](#-safety--atomic-rollback) · [Docs](#-documentation)

<br />

<a href="#-one-command-setup">
  <img src="docs/assets/assetdiet-demo.gif" alt="AssetDiet terminal demo showing audit, savings breakdown, and optimization" width="880" />
</a>

</div>

---

AI coding agents build frontend UIs in seconds, but treat media as opaque blobs — committing 4 MB raw camera photos, uncompressed SVGs, and duplicate icons straight into git. **AssetDiet gives your agent eyes on media**: auditing repos in milliseconds, executing lossless native optimizations, updating source code references, and keeping every byte reversible.

---

## ⚡ One-Command Setup

Connect AssetDiet to your AI coding assistant with zero manual configuration:

```bash
npx -y assetdiet-mcp@latest setup --yes
```

> Automatically detects and registers AssetDiet with **Cursor**, **Claude Desktop**, **Claude Code**, **Windsurf**, and **Codex** with timestamped `.bak` configuration backups.

### Real-World Results

```
public/hero.png          4.8 MB  →  642 KB   (−86.6%)   balanced
public/icons/logo.svg    184 KB  →   42 KB   (−77.2%)   safe
models/character.glb     8.6 MB  →  3.2 MB   (−62.8%)   balanced
```

---

## 🤖 Try This With Your Agent

Once configured, copy and paste this prompt into your AI coding assistant (Cursor Composer, Claude Code, Windsurf, or Claude Desktop):

```markdown
Run an AssetDiet audit on this repo under the safe policy. Show me the top assets by potential savings, any exact duplicates, and a short optimization plan. Don't change any files yet.
```

Your agent will call `assetdiet_audit`, index SHA-256 hashes, surface duplicate groups, and outline a risk-free proposal before asking for your go-ahead.

---

## 💻 Or Run from Your Terminal

```bash
# 1. Read-only audit with instant savings & duplicate discovery
npx -y assetdiet-mcp@latest audit . --policy safe

# 2. Or get a concise 3-line scorecard summary
npx -y assetdiet-mcp@latest audit . --policy safe --summary

# 3. Apply lossless optimizations with atomic journal safety
npx -y assetdiet-mcp@latest optimize . --policy safe
```

<details>
<summary>🛠️ <b>Contributing / Building from Source</b></summary>

```bash
git clone https://github.com/092Abdullah/AssetDiet.git
cd AssetDiet
pnpm install
pnpm build
pnpm test
```

</details>

---

## 🔗 Beyond Files: Codebase Reference Migration

Most optimizers only touch files on disk. **AssetDiet can also update your code when formats change.**

When converting heavy legacy formats (like `.png` to modern `.webp` or `.avif`), your agent uses AssetDiet's AST and regex reference engine:

- **`assetdiet_find_references`**: Traces every code, JSX, TS, CSS, and HTML reference to an asset across the repository.
- **`assetdiet_migrate_references`**: Atomically updates import statements and asset paths in your source files to match the new optimized filenames.

```tsx
// Before
import hero from "./hero.png";
<img src="/assets/hero.png" />;

// After assetdiet_migrate_references
import hero from "./hero.webp";
<img src="/assets/hero.webp" />;
```

---

## 📦 Supported Asset Formats

AssetDiet uses battle-tested native engines and WebAssembly parsers. Zero cloud roundtrips.

| Format                                            | Category      | Engine               | Capabilities                                                                                 |
| :------------------------------------------------ | :------------ | :------------------- | :------------------------------------------------------------------------------------------- |
| `.png`, `.jpg`, `.jpeg`, `.webp`, `.avif`, `.gif` | **Raster**    | **Sharp (libvips)**  | Lossless compression, metadata stripping, palette quantization, alpha preservation           |
| `.svg`                                            | **Vector**    | **SVGO**             | XML comment stripping, unused group cleanup, path precision rounding, viewBox preservation   |
| `.glb`, `.gltf`                                   | **3D Models** | **glTF-Transform**   | Coincident vertex welding, mesh deduplication, unused material/sampler pruning               |
| `.mp4`, `.webm`                                   | **Video**     | **FFmpeg / FFprobe** | H.264/VP9 transcoding, atomic temporary swaps                                                |
| `.woff2`, `.ttf`, `.otf`                          | **Fonts**     | **fontmin / subset** | Glyph subsetting, WOFF2 conversion                                                           |

---

## 🛡️ Safety & Atomic Rollback

Every optimization is journaled. If anything fails mid-run, AssetDiet restores the exact original bytes.

```bash
# List past runs
npx assetdiet-mcp restore --list

# Roll back the last optimization
npx assetdiet-mcp restore --last
```

---

## 📚 Documentation

| Doc | Description |
| --- | --- |
| [Installation](docs/installation.md) | Setup for CLI, MCP, and coding agents |
| [CLI Reference](docs/cli.md) | Full command and flag reference |
| [MCP Tools](docs/mcp-tools.md) | All 16 MCP tools for agents |
| [Configuration](docs/configuration.md) | Policies, ignore files, config schema |
| [Architecture](docs/architecture.md) | How the pipeline works |
| [Security](docs/security.md) | Local-first, no telemetry guarantees |
| [Troubleshooting](docs/troubleshooting.md) | Common issues and doctor checks |
| [Development](docs/development.md) | Contributing and local development |

---

## License

MIT © AssetDiet Contributors
