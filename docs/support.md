# Platform & Runtime Support

This page distinguishes the project's documented platform targets from the combinations exercised by the current CI workflow.

## Runtime requirements

| Component | Requirement |
| --- | --- |
| Node.js | 20.x and 22.x are exercised in CI; package runtime requirement is Node.js 20 or newer |
| pnpm | 9.15.0 is used by CI; source development requires pnpm 9 or newer |
| npm | 9 or newer for package installation workflows |
| FFmpeg / FFprobe | Optional; needed only for supported video operations |

## Operating-system coverage

The CI test matrix runs on Ubuntu, Windows, and macOS using GitHub-hosted runners. The current matrix combines each operating system with Node.js 20.x and 22.x. This is the project's automated CI coverage, not a guarantee that every distribution, architecture, or host environment has been independently tested.

## Documented platform targets

The installation guide documents macOS on Apple Silicon and Intel, Linux distributions on x64 and arm64, and Windows 10/11/Server 2022 on x64. Refer to the [installation guide](installation.md) for details and setup instructions.

## Optional video tooling

FFmpeg and FFprobe are optional system dependencies. They are used for supported video operations when available. If they are not installed or cannot be found on PATH, video-related capabilities may be skipped; run the AssetDiet doctor command to inspect availability.

## Reporting compatibility problems

When reporting a platform issue, include the operating system and version, CPU architecture, Node.js version, AssetDiet version, installation method, and the relevant command or diagnostic output. Remove secrets and private project paths before posting.
