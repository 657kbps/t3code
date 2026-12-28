import * as HostProcess from "@t3tools/shared/HostProcess";
import { resolveSelfInvocation, type SelfInvocation } from "@t3tools/shared/nodeRuntime";
import type { OrchestrationV2ProviderCapabilities } from "@t3tools/contracts/orchestrationV2";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { SparrowSettings } from "../settings.ts";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";
import type * as Scope from "effect/Scope";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type * as EffectAcpErrors from "effect-acp/errors";

import type * as McpProviderSessions from "@t3tools/provider-core/server/McpProviderSessions";
import type * as ProviderHost from "@t3tools/provider-core/server/ProviderHost";
import { makeAcpNativeLoggerFactory } from "@t3tools/provider-acp/server/nativeLogging";
import { mergeProviderInstanceEnvironment } from "@t3tools/provider-core/server/instanceEnvironment";
import type * as AcpSessionRuntime from "@t3tools/provider-acp/server/AcpSessionRuntime";
import * as ProviderEventLoggers from "@t3tools/provider-core/server/ProviderEventLoggers";
import type * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import {
  ProviderAdapterDriverCreateError,
  type ProviderAdapterDriver,
  type ProviderAdapterDriverCreateInput,
} from "@t3tools/provider-core/server/adapterDriver";
import {
  AcpProviderCapabilities,
  makeAcpAdapter,
  type AcpAdapterFlavor,
  type AcpAdapterRuntimeInput,
} from "@t3tools/provider-acp/server/adapter";
import {
  applySparrowModelSelection,
  makeSparrowAcpRuntime,
  SPARROW_CLIENT_CAPABILITIES_META,
  SPARROW_DRIVER_KIND,
  SPARROW_EXTENSION_METHOD,
  SPARROW_PERMISSION_MODE_CONFIG_ID,
  sparrowApprovalOptions,
  sparrowPermissionDisposition,
  sparrowPermissionModeForPolicy,
  SPARROW_THOUGHT_LEVEL_CONFIG_ID,
} from "./acpSupport.ts";

export { SPARROW_DRIVER_KIND } from "./acpSupport.ts";

const SparrowProviderCapabilitiesV2 = {
  ...AcpProviderCapabilities,
  sessions: {
    ...AcpProviderCapabilities.sessions,
    supportsModelSwitchInSession: true,
  },
  threads: {
    ...AcpProviderCapabilities.threads,
    canReadThreadSnapshot: true,
  },
  tools: {
    ...AcpProviderCapabilities.tools,
    supportsMcpTools: true,
  },
  checkpointing: {
    ...AcpProviderCapabilities.checkpointing,
    providerCanReadConversationSnapshot: true,
  },
} satisfies OrchestrationV2ProviderCapabilities;

const sparrowCompactSession: NonNullable<AcpAdapterFlavor["compactSession"]> = {
  supported: (initializeResult) => {
    const meta = initializeResult.agentCapabilities?._meta;
    return typeof meta === "object" && meta !== null && "sparrow/session" in meta;
  },
  compact: (runtime, sessionId) =>
    runtime
      .request(SPARROW_EXTENSION_METHOD, {
        sessionId,
        action: { type: "compact" },
      })
      .pipe(Effect.asVoid),
};

export interface SparrowAdapterV2Options {
  readonly instanceId: ProviderInstanceId;
  readonly settings: SparrowSettings;
  readonly environment: NodeJS.ProcessEnv;
  readonly selfInvocation: SelfInvocation;
  readonly nativeLogging?: Parameters<typeof makeAcpAdapter>[0]["nativeLogging"];
  readonly testHooks?: Parameters<typeof makeAcpAdapter>[0]["testHooks"];
  readonly makeRuntime?: (
    input: AcpAdapterRuntimeInput,
  ) => Effect.Effect<
    AcpSessionRuntime.AcpSessionRuntime["Service"],
    EffectAcpErrors.AcpError,
    ChildProcessSpawner.ChildProcessSpawner | SecureRandom.SecureRandom | Scope.Scope
  >;
  readonly assertComplete?: AcpAdapterFlavor["assertComplete"];
}

function makeSparrowAcpAdapterFlavor(
  options: SparrowAdapterV2Options,
  secureRandom: SecureRandom.SecureRandom["Service"],
): AcpAdapterFlavor {
  const makeRuntime =
    options.makeRuntime ??
    (({ runtimePolicy: _runtimePolicy, processEnvironment, ...input }: AcpAdapterRuntimeInput) =>
      makeSparrowAcpRuntime({
        ...input,
        settings: options.settings,
        environment: { ...options.environment, ...processEnvironment },
      }).pipe(Effect.provideService(SecureRandom.SecureRandom, secureRandom)));

  return {
    driver: SPARROW_DRIVER_KIND,
    runtimeHarness: "sparrow",
    capabilities: SparrowProviderCapabilitiesV2,
    clientCapabilitiesMeta: SPARROW_CLIENT_CAPABILITIES_META,
    mcpOverHttp: true,
    makeRuntime: (input) =>
      makeRuntime(input).pipe(Effect.provideService(SecureRandom.SecureRandom, secureRandom)),
    applyModelSelection: applySparrowModelSelection,
    ownedModelOptionIds: [SPARROW_THOUGHT_LEVEL_CONFIG_ID, SPARROW_PERMISSION_MODE_CONFIG_ID],
    sessionConfigForPolicy: (policy) => [
      {
        id: SPARROW_PERMISSION_MODE_CONFIG_ID,
        value: sparrowPermissionModeForPolicy(policy),
      },
    ],
    permissionDisposition: sparrowPermissionDisposition,
    approvalOptions: sparrowApprovalOptions,
    compactSession: sparrowCompactSession,
    ...(options.assertComplete === undefined ? {} : { assertComplete: options.assertComplete }),
  };
}

export const makeSparrowAdapterV2 = Effect.fn("makeSparrowAdapterV2")(function* (
  options: SparrowAdapterV2Options,
) {
  return yield* makeAcpAdapter({
    instanceId: options.instanceId,
    flavor: makeSparrowAcpAdapterFlavor(options, yield* SecureRandom.SecureRandom),
    selfInvocation: options.selfInvocation,
    ...(options.nativeLogging === undefined ? {} : { nativeLogging: options.nativeLogging }),
    ...(options.testHooks === undefined ? {} : { testHooks: options.testHooks }),
  });
});

export type SparrowAdapterV2DriverEnv =
  | ChildProcessSpawner.ChildProcessSpawner
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | IdAllocator.IdAllocatorV2
  | Path.Path
  | McpProviderSessions.McpProviderSessions
  | ProviderEventLoggers.ProviderEventLoggers
  | ProviderHost.ProviderHost;

export const makeSparrowAdapterV2Driver = (): ProviderAdapterDriver<
  SparrowSettings,
  SparrowAdapterV2DriverEnv
> => ({
  create: Effect.fn("SparrowAdapterV2Driver.create")(
    function* (input: ProviderAdapterDriverCreateInput<SparrowSettings>) {
      const hostEnvironment = yield* HostProcess.Environment;
      const selfInvocation = yield* resolveSelfInvocation();
      const providerEventLoggers = yield* ProviderEventLoggers.ProviderEventLoggers;
      const makeNativeLogger = yield* makeAcpNativeLoggerFactory();
      return yield* makeSparrowAdapterV2({
        instanceId: input.instanceId,
        settings: { ...input.config, enabled: input.enabled },
        environment: yield* mergeProviderInstanceEnvironment(input.environment, hostEnvironment),
        selfInvocation,
        nativeLogging: (threadId) =>
          makeNativeLogger({
            nativeEventLogger: providerEventLoggers.native,
            provider: SPARROW_DRIVER_KIND,
            threadId,
          }),
      });
    },
    (effect, input) =>
      effect.pipe(
        Effect.mapError(
          (cause) =>
            new ProviderAdapterDriverCreateError({
              driver: SPARROW_DRIVER_KIND,
              instanceId: input.instanceId,
              detail: "Failed to create the Sparrow ACP adapter.",
              cause,
            }),
        ),
      ),
  ),
});
