import { managedRuntimeModeDenial } from "@t3tools/client-runtime/contract-labels";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { Todo } from "@t3tools/contracts/todo";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";
import { msg, useMessages } from "gt-react";

import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { useComposerDraftStore } from "~/composerDraftStore";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useScratchProject } from "~/hooks/useScratchProject";
import { useEnvironmentSettings } from "~/hooks/useSettings";
import { resolveProjectDefaultProviderModelSelection } from "~/providerInstances";
import { useProjects } from "~/state/entities";
import { useEnvironmentProviders } from "~/state/environments";
import { useManagedPolicy } from "~/state/managedPolicy";

import { parentOf } from "./todoState";

const COULD_NOT_START = msg("Could not start a thread about this todo");

/** The projects a todo can be linked to: the live, named ones on the todo's own server. */
export function useLinkableProjects(environmentId: EnvironmentId) {
  const projects = useProjects();
  const { scratchWorkspaceRootFor } = useScratchProject();
  return projects.filter(
    (project) =>
      project.environmentId === environmentId &&
      project.archivedAt == null &&
      !isScratchProject(project, scratchWorkspaceRootFor(environmentId)),
  );
}

/**
 * Opens a draft about a todo, its prompt ready for the person to read and send. It starts in the
 * todo's project, else its parent's, else No project, on the todo's own server.
 */
export function useStartTodoThread(environmentId: EnvironmentId, todos: ReadonlyArray<Todo>) {
  const m = useMessages();
  const projects = useLinkableProjects(environmentId);
  const { scratchWorkspaceRootFor, openScratchProject } = useScratchProject();
  const handleNewThread = useNewThreadHandler();
  const providers = useEnvironmentProviders().get(environmentId) ?? [];
  const managedPolicy = useManagedPolicy(environmentId);
  const settings = useEnvironmentSettings(environmentId);

  const fail = (description: string) =>
    toastManager.add(stackedThreadToast({ type: "error", title: m(COULD_NOT_START), description }));

  const promptFor = (todo: Todo, parent: Todo | null) =>
    parent === null
      ? m(
          msg({
            context: "sent to a coding agent; todo_get is a tool name, keep it as is",
          })`This thread is about my todo "${{ title: todo.title }}" (todo ${{ id: todo.id }}). Read it with todo_get first, notes, subtasks and activity included, then tell me where it stands and what you'd do first.`,
        )
      : m(
          msg({
            context: "sent to a coding agent; todo_get is a tool name, keep it as is",
          })`This thread is about my todo "${{ title: todo.title }}" (todo ${{ id: todo.id }}), a subtask of "${{ parentTitle: parent.title }}" (todo ${{ parentId: parent.id }}). Read both with todo_get first, notes, subtasks and activity included, then tell me where it stands and what you'd do first.`,
        );

  // The provider a new draft lands on when none is picked, worked out as the chat view does.
  const defaultProvider = (project: EnvironmentProject) =>
    resolveNewThreadModelSelection({
      defaultSelection:
        resolveProjectSettings(settings, project.id, project).settings.defaultModelSelection ??
        resolveProjectDefaultProviderModelSelection(providers, settings, project.id),
      fallbackSelection: settings.fallbackModelSelection,
      providers,
      settings,
      projectId: project.id,
      now: Date.now(),
    }).selection?.instanceId;

  // Auto only where the draft's provider runs it and no administrator's ceiling is below it.
  const autoAllowed = (instanceId: ProviderInstanceId | null | undefined) => {
    if (managedRuntimeModeDenial(managedPolicy, "auto") !== undefined) return false;
    const provider = providers.find((entry) => entry.instanceId === instanceId);
    if (provider === undefined) return false;
    const modes = provider.supportedRuntimeModes;
    // A provider that reports no modes runs them all.
    return modes === undefined || modes.length === 0 || modes.includes("auto");
  };

  const projectFor = async (todo: Todo): Promise<EnvironmentProject | null> => {
    const linkedId = todo.projectId ?? parentOf(todos, todo)?.projectId ?? null;
    const linked = projects.find((project) => project.id === linkedId);
    if (linked !== undefined) return linked;
    if (scratchWorkspaceRootFor(environmentId) === null) {
      fail(m(msg("This machine cannot start threads without a project.")));
      return null;
    }
    return openScratchProject(environmentId, m(COULD_NOT_START));
  };

  const start = async (todo: Todo) => {
    const project = await projectFor(todo);
    if (project === null) return;
    const opened = await handleNewThread(scopeProjectRef(project.environmentId, project.id), {
      prompt: promptFor(todo, parentOf(todos, todo)),
    }).catch(() => {
      fail(m(msg("T3 Code could not open a new thread.")));
      return null;
    });
    if (opened === null) return;
    const store = useComposerDraftStore.getState();
    const picked = store.getComposerDraft(opened.draftId)?.activeProvider;
    if (autoAllowed(picked ?? defaultProvider(project))) {
      // Both, as the composer's own mode picker does for a draft.
      store.setRuntimeMode(opened.draftId, "auto");
      store.setDraftThreadContext(opened.draftId, { runtimeMode: "auto" });
    }
  };

  return (todo: Todo) => void start(todo);
}
