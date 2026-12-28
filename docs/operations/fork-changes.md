# Fork changes

`customized` is this fork's branch and upstream is `pingdotgg/t3code`. The difference
is not a patch file: an agent merges `upstream/main` and has to keep the intent below,
so this page is the inventory a merge resolves against. Keep it current when the fork
gains or drops a change — a merge that cannot find a change here treats it as upstream's
and can drop it.

## What the branch adds

- **The Sparrow provider** (`packages/provider-sparrow`), a full ACP provider with its
  driver, adapter, skills, status probe, settings and client entry. Upstream has no such
  provider, so every file under it is ours.
- **Fork releases** (`.github/workflows/fork-release.yml`), dispatch-only, tagging
  `v<manifest version>-fork.<n>` from the manifests plus this fork's tags. It never runs
  on push and never writes a version into a tracked file. Upstream tags a release and
  bumps `apps/{server,web,desktop}/package.json` and `packages/contracts/package.json` on
  `main` afterwards, so a sync that stops at the tag still reads the previous version:
  take those four `"version"` fields from the `chore(release): prepare vX` commit, or the
  release is tagged `v<previous>-fork.<n>`. The Android APK takes the
  release version as its `versionName` and its fork tag count as `versionCode`, so it is
  told apart on the device and installs over the previous build.
- **`t3 update` reads this fork's releases**: `packages/shared/src/cliRelease.ts` points
  `CLI_RELEASE_REPOSITORY` at `657kbps/t3code`, and `apps/server/src/cli/update.test.ts`
  asserts the same URL.
- **macOS service permission wrapper** (`native/macos-wrapper/main.c`): macOS keys a TCC
  grant to an executable's path and signature, and the pinned runtime's path carries its
  version, so the launch agent lost Full Disk Access on every update. The macOS archive
  carries a stub (`CLI_ARCHIVE_MAC_WRAPPER_FILE` in `packages/shared/src/cliRelease.ts`)
  that installs once to `<T3 home>/runtime/wrapper/t3` and never changes afterwards; the
  launch agent starts that stub and passes the versioned runtime as its argument, so an
  update rewrites only the argument. `pinnedRuntime.ts` stages and hard-links it once,
  `bootService.ts` builds the three-element `program`, `serviceProtocol.ts` reads the
  runtime back out of the plist (and shares `escapeXmlText`, `unescapeXmlText`,
  `isServiceWrapper`), `serviceLauncher.ts` migrates an unwrapped plist when the wrapper
  is present, `cli/{service,update}.ts` and `docs/user/background-service.md` name the
  fixed path, and `build-cli-archive.ts` / `smoke-cli-archive.ts` compile, sign and
  smoke-test it. `sudo launchctl procinfo <server pid> | grep responsible` names the
  binary a grant is charged to, which is how a report of "agents lost access again" is
  diagnosed. Upstream's `cafe3870bd` (#25999) instead copies `t3` into `runtime/launcher/t3`
  on every update, which changes the cdhash on ad-hoc signed fork builds (`fork-release.yml`
  has no Developer ID identity), so a merge keeps the fork's `bootService.ts` (which also
  conflicts for the launch agent stop) and `serviceLauncher.ts` wrapper repointing, drops
  upstream's `launcherDir` / `publishServiceLauncher` / `launcherCopyServiceUnit` copy path,
  and re-applies the archive compile, sign and smoke steps.
- **Mobile row split** (`apps/mobile/src/features/threads/thread-list-items.tsx`): upstream's
  `ThreadListRow` keeps its name as a two-variant wrapper, and the bodies live in
  `ThreadListSlimRow` and `ThreadListCardRow`. Menu actions resolve lazily through
  `Menu.resolveActions` instead of building the tree at mount. Upstream's edits to the row
  land in the wrapper, so a merge moves them into both bodies.
- **Mobile APK updates** (`apps/mobile/src/features/updates/`): Android builds made by
  `fork-release.yml` check this fork's releases from **Settings → About → Updates**,
  download `T3-Code-<version>-arm64-v8a.apk`, and open the Android installer. The workflow
  sets `T3CODE_MOBILE_APK_UPDATES=1`, which adds `REQUEST_INSTALL_PACKAGES` and the About
  section; store builds keep both out.

## Temporary fixes for upstream bugs

A fix here exists only until upstream lands its own. When a sync finds upstream's fix,
take upstream's code for the whole change and delete the fork's version and this entry;
never re-apply the fork's code on top of it. If upstream has no fix yet, keep this one.

- **Stopping the macOS launch agent** — upstream
  [#11995](https://github.com/pingdotgg/t3code/issues/11995), fix
  [PR #26088](https://github.com/pingdotgg/t3code/pull/26088). macOS 15 rejects
  `launchctl bootout --wait` with a usage error (exit 64) and stops nothing, so the old job
  kept the label and the following `bootstrap` failed with EIO (exit 5); `t3 update`,
  `t3 service install` and `t3 service restart` all failed and left the old service
  running. `apps/server/src/cloud/bootService.ts` boots the agent out with a plain
  `launchctl bootout` and polls `launchctl print` until the label is gone, within the stop
  timeout (including `LAUNCHD_RELOAD_SCRIPT`, which upstream `v0.1.18` also wrote with
  `bootout --wait`). The launchd tests in `apps/server/src/cloud/bootService.test.ts` model those
  exit codes. When upstream merges its fix, take upstream's `bootService.ts` and tests.

## Where it meets upstream

Registering a provider touches shared files, so a sync conflicts there. Each seam keeps
upstream's shape and the fork's behavior:

- **Contracts** — `packages/contracts/src/{providerPolicy,model,settings,server,managedPolicy,auth}.ts`
  carry the Sparrow provider id, its model options and its managed-policy plumbing.
- **Server provider plumbing** — `apps/server/src/provider/{builtInDrivers,providerStatusCache,settingsSecrets}.ts`,
  `model-manifest.json`, and the driver registration the provider needs. `agentContextBudget.json`
  is not hand-edited: `apps/server/src/provider/AgentContextBudget.test.ts` measures it,
  so a merge writes the values that test reports.
- **Policy and runtime modes** — `apps/server/src/policy/{managedProviders,managedSettings}.ts`
  and `apps/server/src/orchestration-v2/RuntimePolicy.ts` (with the Claude and Codex
  adapters beside it) map the fork's runtime modes onto the provider.
- **Sparrow has no read-only mode** — Sparrow dropped it, so `SparrowRuntimeMode` is
  `workspace-write` and `full-access`: `SPARROW_SUPPORTED_RUNTIME_MODES`,
  `SPARROW_RUNTIME_MODES` and `sparrowPermissionModeForPolicy` list and map only those,
  and a read-only runtime mode or sandbox runs in `workspace_write`, the narrowest mode
  Sparrow has. `StoredSparrowRuntimeMode` reads a settings value saved as `read-only` as
  `workspace-write`, and `clampSparrowRuntimeMode` clamps to it, so an older settings
  file still decodes under a managed ceiling.
- **Provider runtime mode limits** — upstream's `ProviderRuntimeModeLimit` (`server.getProviderRuntimeModeLimits`,
  `useProviderRuntimeModeLimits`, `ComposerContextPermissions`' `instanceId` and `cwd`) sits
  beside the fork's `ServerProviderRuntimeMode` list. Both stay, the fork's list first:
  `runtimeModeConfig.ts`, `thread-settings-options.ts`, `ThreadSettingsSheet.tsx`, `ChatComposer.tsx`.
- **MCP surface** — `apps/server/src/mcp/{McpInvocationContext,delegatedTaskModes}.ts` and
  `mcp/toolkits/project/handlers.ts` expose it to delegated tasks.
- **ACP policy reuse** — `packages/provider-acp/src/server/clientPolicy.ts` exports and
  renames the policy helpers so Sparrow can reuse them instead of copying them.
- **Clients** — `packages/client-runtime/src/{contractLabels,providerClients}.ts`, the web
  composer and settings screens under `apps/web/src/components/{chat,settings,auth}`, and
  the mobile thread and settings screens with `apps/mobile/src/lib/modelOptions.ts`.
- **Translations** — `apps/{web,mobile}/src/i18n/translations/*.json`. Both sides' keys
  stay; where both changed one key, this fork's text wins. Run the app's `gt generate`
  before committing a merge: it prunes the keys the fork's deletions left dead, and
  `i18n:check` fails on them.
- **Mobile test projects** — `apps/mobile/vite.config.ts` `reactTests` decides which files
  get a DOM. Take upstream's list, then re-add the entries naming fork-only tests; dropped,
  they run in the Node project and fail on `document`.
- **Workspace wiring** — the `packages/provider-sparrow` entries in `package.json`,
  `apps/server/package.json`, `packages/client-runtime/package.json` and `pnpm-lock.yaml`.
  A lockfile conflict takes upstream's file, then `vp i` relinks the fork's package. A merge that
  resolved the lockfile by itself can still leave pnpm's "Broken lockfile" error; it takes the
  same recovery.
- **Workflows** — `customized` keeps upstream's `.github/workflows/*.yml` so a
  sync merges them instead of reporting a modify/delete conflict for each one.
  They are disabled through the GitHub API, not deleted; only
  `.github/workflows/fork-release.yml` stays enabled. A workflow upstream adds
  arrives active, so disable it after the sync.

## What is deleted on purpose

- `scripts/notify-discord-release.{ts,test.ts}`, which upstream keeps and this fork does
  not run.
- **Product telemetry and analytics**, in full: the server's analytics, identify,
  provider-dimension and feature-usage services, relay tracing, the feedback services with
  their MCP toolkit, the mobile crash reporting and OTLP tracing, and the desktop
  relay-telemetry IPC, along with `docs/internals/08_product-analytics.md` and
  `docs/user/telemetry.md`. A merge keeps those files deleted and re-removes the wiring
  upstream adds back: the `telemetry` managed-policy toggle and its template, the
  `agentFeedback` settings, `relayTracingAllowed` in the server config payload,
  `AnalyticsDevice` in the mobile client capabilities, and `clientAnalyticsProps` as
  `layerWsRpc`'s second parameter with every call site that passes it.
- **Telemetry**: product analytics (`apps/server/src/telemetry/`, `packages/shared/src/telemetryId.ts`),
  agent feedback (`apps/server/src/feedback/`, its MCP toolkit, CLI command, client cards and eval case),
  relay client tracing (`packages/shared/src/relayTracing.ts`, `apps/server/src/cloud/relayTracing.ts`,
  `apps/server/src/cloud/traceRelayRequest.ts`, the mobile relay tracing layer, and the desktop
  `getRelayTelemetryEnabled` channel), mobile crash reporting
  (`apps/mobile/src/features/observability/`, `expo-observe`), and the relay's
  `infra/relay/src/mobileTelemetry/` route with its Axiom datasets. The relay's FCM push
  payloads still hash the account id for 2.4.0+ clients, so
  `infra/relay/src/agentActivity/fcmPayloads.ts` computes it with `@noble/hashes` instead of
  the deleted `hashTelemetryId`. The managed-policy `telemetry` limit,
  `T3CODE_TELEMETRY_ENABLED` and the `T3CODE_TELEMETRY_CHANNEL` build define are gone too;
  the build define is now `T3CODE_RELEASE_CHANNEL` (while `packages/shared/src/managedPolicyFile.ts`
  and `apps/server/src/persistence/legacyTurnItemPayload.ts` keep legacy policy files and
  `feedback_request` database rows readable). `infra/relay/stories/AccountDeletionAndTelemetry.story.ts`
  keeps only the account-deletion story. The variable also left `ShellEnvironmentPatch`
  (`packages/contracts/src/resourceTelemetry.ts`), the desktop shell's env-name lists and its
  Windows profile probe; upstream's test for it is adapted to the retained `DO_NOT_TRACK`
  rather than restored. `docs/user/telemetry.md` became
  `docs/user/diagnostics-export.md`, and `docs/internals/08_product-analytics.md` is gone. A sync
  keeps these deletions: take this fork's version for the whole change instead of restoring
  upstream's. The deletion also covers `v0.1.18`'s tiered telemetry subsystem
  (`telemetryTier` / `TelemetryTier`, `apps/server/src/telemetry/{HealthTelemetry,eventProjection,toolNames}.ts`,
  `apps/server/testkit/AnalyticsFixtures.ts`, `apps/web/src/components/settings/TelemetrySettings.tsx`,
  `apps/web/src/lib/telemetryFleet{,.logic}.ts`, `apps/web/src/lib/clientErrorReporting.ts`, and the
  `server.setTelemetryTier` / `server.reportClientError` RPCs), while keeping
  `apps/desktop/src/telemetry/DesktopLowPowerMode.ts` (local Linux power profile),
  `apps/server/src/observability/{DefectReporter,EventLoopMonitor}.ts` without analytics reporting,
  and pure `listsVendorModels` / `modelIdCandidates` helpers inlined in
  `apps/server/src/wrapped/modelNames.ts` for Wrapped. The deletion reaches lines upstream keeps editing, so a sync conflicts beside a
  removed line rather than on a changed one: the `observability/observe` import in
  `apps/mobile/index.ts`, `withLocalTracing` and its webhook call in
  `apps/server/src/scheduledTasks/ScheduledTaskService.ts`, and the `T3CODE_TELEMETRY_ENABLED`
  entry in `scripts/smoke-desktop-app.ts`. Upstream's span sampling is the recurring case: it
  rewraps service definitions as `Effect.fn(name, { attributes: routineSpan })`, so wherever the
  fork removed `withLocalTracing` from such a wrapper or its imports, keep `routineSpan` and
  leave the tracing out. Everything else — local resource monitoring, local trace files, and
  user-configured OTLP export — stays. A new page upstream's docs copy pass adds re-points its
  `./telemetry.md` links at `diagnostics-export.md`, and drops its row for the deleted `t3 feedback`
  command.

## Mirroring `main`

`main` stays an exact mirror of `upstream/main` and never carries a commit of ours, so
pushing it is a fast-forward. GitHub runs a push's workflows from the pushed tree, so the
upstream workflows are switched off through the API before any push and any run that
started anyway is cancelled. They exist on both branches, so a sync only needs to disable
a workflow upstream newly adds. `gh` resolves this repository to its parent, so every
call passes `-R 657kbps/t3code`. `Fork release` is the one workflow that stays enabled;
check that it still is after the sweep, since a disabled one cannot be dispatched.

## Staying inside the checkout

Every step of a sync runs inside this checkout and needs no wider sandbox: the pnpm
store lives at `node_modules/.pnpm-store`, and `gh` and `git` only read `~/.config` and
`~/.ssh`, which the sandbox already allows. A step that would have to write outside the
checkout is one to leave for a human rather than a reason to widen the sandbox.
