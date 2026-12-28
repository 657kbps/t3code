import { resolveThreadProviderStack } from "@t3tools/client-runtime/state/models";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { createInboxReturnTracker } from "@t3tools/client-runtime/state/thread-inbox";
import { type ThreadListStatus } from "@t3tools/client-runtime/state/thread-list";
import {
  THREAD_LIST_SETTLED_PAGE_COUNT,
  type ThreadListRowItem as SharedThreadListRowItem,
  type ThreadListVariant,
} from "@t3tools/client-runtime/state/thread-list";
import {
  resolveSnoozePresets,
  type SnoozePreset,
} from "@t3tools/client-runtime/state/thread-settled";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { SnoozePresetSetting } from "@t3tools/contracts/settings";
import { mSource, msg, part as gtPart, plural } from "gt-react-native";

import type { ThreadListProvider } from "../../state/thread-list-environments";

import { getLocale } from "gt-react-native";
import type { MessageResolver } from "../../i18n/messages";
import type { PendingNewTask } from "../../state/use-pending-new-tasks";

export type ThreadListRowItem = SharedThreadListRowItem<PendingNewTask>;

export const threadListInboxReturns = createInboxReturnTracker();

export function resolveThreadListProviderStack(
  thread: Pick<EnvironmentThreadShell, "providerInstanceHistory" | "modelSelection" | "runtime">,
  providers: ReadonlyArray<ThreadListProvider> | undefined,
): ReadonlyArray<ThreadListProvider> {
  if (providers === undefined) return [];
  const stack = resolveThreadProviderStack(thread).flatMap((instanceId) => {
    const provider = providers.find((candidate) => candidate.instanceId === instanceId);
    return provider === undefined ? [] : [provider];
  });
  const currentInstanceId = thread.runtime?.providerInstanceId ?? thread.modelSelection.instanceId;
  return stack.at(-1)?.instanceId === currentInstanceId ? stack : [];
}

export type { ThreadListStatus };

const EMPTY_SNOOZE_PRESETS: ReadonlyArray<SnoozePreset> = [];
const SNOOZE_PRESET_CACHE_LIMIT = 8;
const SNOOZE_PRESET_FORMAT_KEY_RECHECK_MS = 1_000;
let snoozePresetFormatKey = "";
let snoozePresetFormatKeyCheckedAt = 0;
const snoozePresetCache: Array<{
  readonly now: string;
  readonly presets: ReadonlyArray<SnoozePresetSetting> | undefined;
  readonly locale: string;
  readonly formatKey: string;
  readonly resolve: MessageResolver;
  readonly result: ReadonlyArray<SnoozePreset>;
}> = [];

// Locale and hour cycle matter as much as the zone: a 12/24-hour switch must not reuse labels.
function currentSnoozePresetFormatKey(): string {
  const now = Date.now();
  if (
    snoozePresetFormatKey === "" ||
    Math.abs(now - snoozePresetFormatKeyCheckedAt) >= SNOOZE_PRESET_FORMAT_KEY_RECHECK_MS
  ) {
    snoozePresetFormatKeyCheckedAt = now;
    const options = Intl.DateTimeFormat().resolvedOptions();
    snoozePresetFormatKey = `${options.timeZone}|${options.locale}|${options.hourCycle ?? ""}`;
  }
  return snoozePresetFormatKey;
}

/**
 * Presets for a row's snooze menu, read at the list's minute instead of the
 * clock: the compiler keys a row's memo on its inputs, so a clock read inside
 * it would keep the times from the row's first render.
 */
function presetOptions(presets: ReadonlyArray<SnoozePresetSetting> | undefined) {
  return presets ? { presets } : {};
}

export function resolveThreadListSnoozePresets(
  input: {
    readonly secondary: "snooze" | null;
    readonly now: string;
    readonly presets: ReadonlyArray<SnoozePresetSetting> | undefined;
  },
  resolve: MessageResolver = mSource,
): ReadonlyArray<SnoozePreset> {
  if (input.secondary !== "snooze") return EMPTY_SNOOZE_PRESETS;
  const locale = getLocale();
  const formatKey = currentSnoozePresetFormatKey();
  const cached = snoozePresetCache.find(
    (entry) =>
      entry.now === input.now &&
      entry.presets === input.presets &&
      entry.locale === locale &&
      entry.formatKey === formatKey &&
      entry.resolve === resolve,
  );
  if (cached !== undefined) return cached.result;
  const result = resolveSnoozePresets(new Date(input.now), presetOptions(input.presets), resolve);
  if (snoozePresetCache.length >= SNOOZE_PRESET_CACHE_LIMIT) {
    snoozePresetCache.shift();
  }
  snoozePresetCache.push({
    now: input.now,
    presets: input.presets,
    locale,
    formatKey,
    resolve,
    result,
  });
  return result;
}

export function isThreadListRowItem(value: { readonly type: string }): value is ThreadListRowItem {
  return (
    value.type === "list-thread" ||
    value.type === "list-group" ||
    value.type === "list-pending" ||
    value.type === "list-project-folder" ||
    value.type === "list-project-folder-more" ||
    value.type === "list-working-shelf" ||
    value.type === "list-snoozed-shelf" ||
    value.type === "list-settled-shelf"
  );
}

export function resolveThreadListSnoozePresetsByEnvironment(
  presetsByEnvironment: ReadonlyMap<EnvironmentId, ReadonlyArray<SnoozePresetSetting> | undefined>,
  now: string,
  resolve: MessageResolver,
  // Keep the memo keyed to the catalog even if its resolver retains its identity.
  _locale: string,
): ReadonlyMap<EnvironmentId, ReadonlyArray<SnoozePreset>> {
  const bySettings = new Map<
    ReadonlyArray<SnoozePresetSetting> | undefined,
    ReadonlyArray<SnoozePreset>
  >();
  const date = new Date(now);
  return new Map(
    Array.from(presetsByEnvironment, ([environmentId, settings]) => {
      let presets = bySettings.get(settings);
      if (!presets) {
        presets = resolveSnoozePresets(date, settings ? { presets: settings } : {}, resolve);
        bySettings.set(settings, presets);
      }
      return [environmentId, presets];
    }),
  );
}

export function threadListShowMoreAccessibilityLabel(
  hiddenCount: number,
  resolve: MessageResolver = mSource,
): string {
  return resolve(
    msg`${plural(
      { count: Math.min(hiddenCount, THREAD_LIST_SETTLED_PAGE_COUNT) },
      {
        one: gtPart`Show ${{ count: Math.min(hiddenCount, THREAD_LIST_SETTLED_PAGE_COUNT) }} more settled thread`,
        other: gtPart`Show ${{ count: Math.min(hiddenCount, THREAD_LIST_SETTLED_PAGE_COUNT) }} more settled threads`,
      },
    )}`,
  );
}

export function threadListRowAccessibilityLabel(
  input: {
    readonly title: string;
    readonly variant: ThreadListVariant;
    readonly woke: boolean;
    readonly statusLabel: string | undefined;
    readonly timeLabel: string;
    readonly snoozeWakeLabel: string | undefined;
    readonly providerNameLabel: string | null;
    readonly hasQueuedMessages: boolean;
    readonly regeneratingTitle: boolean;
  },
  resolve: MessageResolver = mSource,
): string {
  // Mirrors the row's meta line: a card shows Woke, else its status, else the time.
  const meta =
    input.variant === "slim"
      ? (input.snoozeWakeLabel ?? input.timeLabel)
      : input.woke
        ? resolve(msg({ context: "thread came back from snooze" })`Woke`)
        : (input.statusLabel ?? input.timeLabel);
  // Leaves out empty parts, such as a ready row's time label while its Done is hidden.
  return [
    input.title,
    meta,
    input.providerNameLabel,
    input.hasQueuedMessages ? resolve(msg("messages queued to send")) : null,
    input.regeneratingTitle ? resolve(msg("regenerating title")) : null,
  ]
    .filter(Boolean)
    .join(", ");
}
