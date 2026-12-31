# Security & Privacy Policy

AssetDiet is designed with a **local-first** security model. This document explains how AssetDiet handles files, processes data, and interacts with AI coding assistants.

## 1. Local-First Processing

- **No remote asset uploads:** AssetDiet processes supported assets on the local machine using local native and WebAssembly-based engines. Asset files are not uploaded to an AssetDiet cloud service.
- **No analytics or telemetry:** AssetDiet does not include analytics trackers, telemetry beacons, or external reporting endpoints.

## 2. AI Coding Assistant Context

When an AI assistant invokes an AssetDiet MCP tool, AssetDiet returns information such as file names, dimensions, byte sizes, and estimated savings over the local stdio connection.

The assistant or its model provider may include that tool output in model context according to the provider's own privacy policy and settings. AssetDiet itself does not send tool output to those model providers.

Before sharing tool output with an AI service, review whether file paths or project metadata are sensitive.

## 3. Filesystem Safety

AssetDiet is designed to reduce the risk of data loss during optimization:

1. Original files are backed up before supported modifications.
2. Transaction state is journaled.
3. Optimized output is written to temporary files and validated before replacement.
4. A restore command is provided for supported optimization runs.

These safeguards do not replace normal backups or version control. Keep your own project backups, especially before running bulk or aggressive optimization.

## 4. Subprocess Execution

AssetDiet may invoke FFmpeg and FFprobe when available for supported video operations. Review the installed versions and only use trusted binaries from reputable sources.

## 5. Reporting a Security Vulnerability

Do not report vulnerabilities in public issues. Follow the private reporting process in [SECURITY.md](../SECURITY.md). There is currently no dedicated security-reporting email address.
