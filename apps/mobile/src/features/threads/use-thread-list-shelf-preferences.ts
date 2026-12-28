import { useAtomValue } from "@effect/atom-react";
import { toggleThreadGroupCollapse } from "@t3tools/client-runtime/state/thread-groups";
import type { ThreadListGroupHeading } from "@t3tools/client-runtime/state/thread-list";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useMemo } from "react";

import { mobilePreferencesAtom, saveMobilePreferences } from "../../state/preferences";
import { useAtomCommand } from "../../state/use-atom-command";

const SHELF_LOADED = 1 << 0;
const SNOOZED_EXPANDED = 1 << 1;
const SETTLED_EXPANDED = 1 << 2;
const WORKING_ENABLED = 1 << 3;
const WORKING_EXPANDED = 1 << 4;
const BORING_SIDEBAR = 1 << 5;

export function useThreadListShelfPreferences() {
  const flags = useAtomValue(mobilePreferencesAtom, (result) => {
    if (!AsyncResult.isSuccess(result)) return 0;
    const prefs = result.value;
    return (
      SHELF_LOADED |
      (prefs.threadListSnoozedShelfExpanded === true ? SNOOZED_EXPANDED : 0) |
      (prefs.threadListSettledShelfExpanded === true ? SETTLED_EXPANDED : 0) |
      (prefs.workingShelfEnabled !== false ? WORKING_ENABLED : 0) |
      (prefs.threadListWorkingShelfExpanded === true ? WORKING_EXPANDED : 0) |
      (prefs.boringSidebarEnabled === true ? BORING_SIDEBAR : 0)
    );
  });
  const collapsedFolders = useAtomValue(mobilePreferencesAtom, (result) =>
    AsyncResult.isSuccess(result) ? result.value.threadListCollapsedProjectFolders : null,
  );
  const toggledGroups = useAtomValue(mobilePreferencesAtom, (result) =>
    AsyncResult.isSuccess(result) ? result.value.threadListToggledGroups : null,
  );
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const loaded = (flags & SHELF_LOADED) !== 0;
  const snoozedShelfExpanded = (flags & SNOOZED_EXPANDED) !== 0;
  const settledShelfExpanded = (flags & SETTLED_EXPANDED) !== 0;
  const workingShelfEnabled = (flags & WORKING_ENABLED) !== 0;
  const workingShelfExpanded = (flags & WORKING_EXPANDED) !== 0;
  const boringSidebarEnabled = (flags & BORING_SIDEBAR) !== 0;
  const collapsedProjectFolderKeys = useMemo(
    () => new Set(collapsedFolders ?? []),
    [collapsedFolders],
  );
  const toggledGroupKeys = useMemo(() => new Set(toggledGroups ?? []), [toggledGroups]);

  // Transforms read optimistic state so same-frame presses toggle twice.
  const toggleSnoozedShelf = () => {
    if (!loaded) return;
    void savePreferences({
      transform: (current) => ({
        threadListSnoozedShelfExpanded: current.threadListSnoozedShelfExpanded !== true,
      }),
    });
  };
  const toggleSettledShelf = () => {
    if (!loaded) return;
    void savePreferences({
      transform: (current) => ({
        threadListSettledShelfExpanded: current.threadListSettledShelfExpanded !== true,
      }),
    });
  };
  const toggleWorkingShelf = () => {
    if (!loaded) return;
    void savePreferences({
      transform: (current) => ({
        threadListWorkingShelfExpanded: current.threadListWorkingShelfExpanded !== true,
      }),
    });
  };
  const toggleProjectFolder = (folderKey: string) => {
    if (!loaded) return;
    void savePreferences({
      transform: (current) => {
        const next = new Set(current.threadListCollapsedProjectFolders ?? []);
        if (!next.delete(folderKey)) next.add(folderKey);
        return { threadListCollapsedProjectFolders: [...next] };
      },
    });
  };

  const toggleThreadGroup = ({ section, group }: ThreadListGroupHeading) => {
    if (!loaded) return;
    void savePreferences({
      transform: (current) => ({
        threadListToggledGroups: toggleThreadGroupCollapse(
          current.threadListToggledGroups ?? [],
          section,
          group.id,
        ),
      }),
    });
  };

  return {
    loaded,
    settledShelfExpanded,
    snoozedShelfExpanded,
    workingShelfEnabled,
    workingShelfExpanded,
    boringSidebarEnabled,
    collapsedProjectFolderKeys,
    toggledGroupKeys,
    toggleThreadGroup,
    toggleSettledShelf,
    toggleSnoozedShelf,
    toggleWorkingShelf,
    toggleProjectFolder,
  } as const;
}
