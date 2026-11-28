# Installer build and acceptance evidence

## Verified build

- [Successful GitHub Actions run 46166692192](https://github.com/DeepuExplainsAi/SuperMan/actions/runs/46166692192)
- Tested code commit: `ec8ad2672cb86ba2d32b01c1c5458f58ca55fd2f`
- [PR #1](https://github.com/DeepuExplainsAi/SuperMan/pull/1)
- Result: verification job, all six packaging/acceptance jobs, and the additional Apple Silicon acceptance job **passed**.

## Downloads

Each link downloads a bundle containing the three listed formats. These are CI test artifacts, not a published release. GitHub sign-in/repository access may be required. GitHub reports retention expiry on **2026-12-12 UTC**; rebuild if the artifacts have expired.

| Platform | Architecture | Formats | Artifact |
|---|---|---|---|
| Windows | x64 | NSIS setup EXE, MSI, portable EXE | [installers-win-x64](https://github.com/DeepuExplainsAi/SuperMan/actions/runs/46166692192/artifacts/15272212634) |
| Windows | ARM64 | NSIS setup EXE, MSI, portable EXE | [installers-win-arm64](https://github.com/DeepuExplainsAi/SuperMan/actions/runs/46166692192/artifacts/15272547470) |
| Windows | ia32 / 32-bit | NSIS setup EXE, MSI, portable EXE | [installers-win-ia32](https://github.com/DeepuExplainsAi/SuperMan/actions/runs/46166692192/artifacts/15272461906) |
| Linux | x64 | AppImage, deb, rpm | [installers-linux-x64](https://github.com/DeepuExplainsAi/SuperMan/actions/runs/46166692192/artifacts/15272028203) |
| Linux | ARM64 | AppImage, deb, rpm | [installers-linux-arm64](https://github.com/DeepuExplainsAi/SuperMan/actions/runs/46166692192/artifacts/15272227536) |
| macOS | Universal: Intel + Apple Silicon | DMG, PKG, ZIP | [installers-mac-universal](https://github.com/DeepuExplainsAi/SuperMan/actions/runs/46166692192/artifacts/15273570657) |

Total: **18 format/architecture combinations in six bundles**. The universal Mac bundle was exercised on both Intel and Apple Silicon.

## What passed

- TypeScript, strict lint, safe-fetch/private-address protections, log redaction, local integration tests, standalone dependency-copy regression and universal after-pack regression.
- Production standalone build and forced-local/default-local smoke tests.
- Actual packaged Electron runtime and native PTY execution on Windows x64/ARM64/ia32, Linux x64/ARM64, and macOS Intel/Apple Silicon.
- Packaged backend boot, automatic owner session, provisioning/computers, terminal tickets, Host/CSRF checks, UI task relay, real scheduler tick, loopback MCP connector, authenticated readiness and mock media-capability discovery. Exercised local-mode paths made no Orgo/Supabase requests; inference uses a loopback test model.
- Packaged GUI launch, isolated app data, preload/renderer isolation, first-launch autostart registration and enable/disable toggles, close-to-tray, reopen and embedded backend shutdown.
- Mac native sharp/libvips image processing, app-bundle signature integrity and DMG integrity. The actual PKG was installed into `/Applications` and tested on Intel; the produced universal ZIP was installed into `/Applications` and tested on Apple Silicon.
- Audit gate: zero high/critical findings at verification; six moderate build-tool findings remain. Production dependencies reported zero findings.

Linux GUI tests run with Xvfb and a test-only `--no-sandbox` launch argument. Shipping BrowserWindow isolation and sandbox settings remain enabled.

## Fixes verified by the successful run

- Explicit packaging of standalone server root dependencies.
- Materialized Next directory aliases for Windows MSI and explicit per-job target architectures.
- Both Mac architectures' exact-version sharp/libvips dependencies and executable PTY spawn-helper permissions.
- Copying shared server resources after universal app merging.
- Ad-hoc signing of the modified Mac bundle, followed by signature verification and installed-app acceptance. Autostart assertions were retained, not skipped.
- Bounded subprocess/GUI failure cleanup to prevent acceptance hangs.

## Not established by this run

A passing build/test matrix is not a claim that every feature works perfectly or that the application is release-ready.

- Windows NSIS/MSI and Linux package-manager install/uninstall flows were **not** executed. Their checks launch the packaged unpacked app, not each installer format. The Windows portable self-extractor and Linux AppImage launcher were not separately exercised. macOS DMG drag-install was not exercised; its integrity was verified, while PKG and ZIP installation were executed.
- Autostart registration/toggling passed, but actual launch after logout/login or reboot was not tested.
- Mac bundles are **ad-hoc signed**, not Developer ID signed or notarized. Windows packages have no distribution signature. OS trust warnings may appear; do not disable system security to install them.
- Screen Recording/Accessibility/microphone permission prompts, real desktop capture/input, tray interaction by a person and Linux Wayland compatibility need native acceptance.
- Live model providers, real downloaded models, external OAuth/MCP/media integrations, speech recognition quality and generator dependency downloads/rendering still need credentials/dependencies and end-to-end testing.
- Full upstream feature parity remains incomplete; see [local migration status](LOCAL_MIGRATION_STATUS.md).

Keep installers, downloaded binaries and test databases out of Git. No public release was created and PR #1 was not merged.
