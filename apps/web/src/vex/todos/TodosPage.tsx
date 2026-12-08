import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, Todo, TodoSaveInput, TodoSpace } from "@t3tools/contracts";
import { getRouteApi } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { XIcon } from "lucide-react";
import { useState } from "react";

import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "~/components/WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { SidebarInset } from "~/components/ui/sidebar";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { isElectron } from "~/env";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";

import { QuickAdd, TodoDetail, TodoNumber } from "./TodoBits";
import { TodosBoard } from "./TodosBoard";
import { TodosInbox, TodosLater } from "./TodosList";
import { useTodosEnvironment } from "./todoEnvironment";
import { cardsIn, saveTodo, todosLive } from "./todoState";

export const TODO_VIEWS = ["board", "inbox", "later"] as const;
export type TodoView = (typeof TODO_VIEWS)[number];

const SPACES = ["all", "personal", "work"] as const;
type SpaceFilter = TodoSpace | "all";

const routeApi = getRouteApi("/_chat/todos");

function Message({ children }: { readonly children: React.ReactNode }) {
  return <p className="px-5 pt-8 text-sm text-muted-foreground sm:px-6">{children}</p>;
}

function TodosContent({
  environmentId,
  space,
}: {
  readonly environmentId: EnvironmentId;
  readonly space: SpaceFilter;
}) {
  const gt = useGT();
  const view = routeApi.useSearch({ select: (search) => search.view }) ?? "board";
  const navigate = routeApi.useNavigate();
  const query = useEnvironmentQuery(todosLive({ environmentId, input: {} }));
  const canEdit = useAtomValue(saveTodo.permissionAtom(environmentId));
  const save = useAtomCommand(saveTodo);
  const [openId, setOpenId] = useState<Todo["id"] | null>(null);

  if (query.data === null) {
    return <Message>{query.error ?? <T>Loading your todos…</T>}</Message>;
  }

  const todos = query.data.todos.filter((todo) => space === "all" || todo.space === space);
  const open = todos.find((todo) => todo.id === openId) ?? null;
  const onSave = (input: TodoSaveInput) => void save({ environmentId, input });
  const count = (state: Todo["state"]) => cardsIn(todos, state).length;
  const props = {
    todos,
    showSpace: space === "all",
    canEdit,
    openId: open?.id ?? null,
    onOpen: setOpenId,
    onSave,
  };
  const inboxCount = count("inbox");
  const laterCount = count("later");

  return (
    <div className="flex min-h-0 flex-1">
      <div className="scrollbar-gutter-both min-w-0 flex-1 overflow-y-auto">
        <div className="flex flex-col gap-4 pt-5 pb-10">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 sm:px-6">
            <ToggleGroup
              aria-label={gt`View`}
              value={[view]}
              onValueChange={(next) => {
                const value = TODO_VIEWS.find((candidate) => candidate === next[0]);
                if (!value) return;
                setOpenId(null);
                void navigate({ search: { view: value }, replace: true });
              }}
            >
              <Toggle value="inbox">
                <T context="todo list column">Inbox</T>
                {inboxCount > 0 ? (
                  <Badge variant="info" size="sm">
                    {inboxCount}
                  </Badge>
                ) : null}
              </Toggle>
              <Toggle value="board">
                <T context="todo list view">Board</T>
              </Toggle>
              <Toggle value="later">
                <T context="todo list column">Later</T>
                {laterCount > 0 ? (
                  <span className="text-xs text-muted-foreground tabular-nums">{laterCount}</span>
                ) : null}
              </Toggle>
            </ToggleGroup>
            <QuickAdd
              size="lg"
              className="max-w-md min-w-56 flex-1"
              placeholder={gt`Add a todo…`}
              label={gt`Add to Inbox`}
              disabled={!canEdit}
              onAdd={(title) => onSave({ title, space: space === "all" ? "personal" : space })}
            />
          </div>
          {view === "board" ? <TodosBoard {...props} /> : null}
          {view === "inbox" ? <TodosInbox {...props} /> : null}
          {view === "later" ? <TodosLater {...props} /> : null}
        </div>
      </div>

      {open ? (
        <aside
          aria-label={gt`Todo details`}
          className="fixed inset-0 z-40 flex flex-col overflow-y-auto bg-background lg:static lg:z-auto lg:w-[26rem] lg:shrink-0 lg:border-l"
        >
          <div className="flex items-center justify-between px-5 pt-4">
            <span className="flex items-baseline gap-1.5 text-xs font-medium text-muted-foreground">
              <T>Todo</T>
              <TodoNumber todo={open} />
            </span>
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`Close`}
              onClick={() => setOpenId(null)}
            >
              <XIcon />
            </Button>
          </div>
          <div className="px-5 pt-3 pb-10">
            <TodoDetail
              key={open.id}
              todo={open}
              todos={todos}
              canEdit={canEdit}
              onOpen={setOpenId}
              onSave={onSave}
            />
          </div>
        </aside>
      ) : null}
    </div>
  );
}

/** One list for the person and their agents: both change it, and both see the other's changes. */
export function TodosPage() {
  const gt = useGT();
  const { environmentId, environments, pick } = useTodosEnvironment();
  const [space, setSpace] = useState<SpaceFilter>("all");

  return (
    <SidebarInset
      {...workspaceAreaProps("todos", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="relative flex min-h-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="bg-background">
          <WorkspaceBreadcrumb ariaLabel={gt`Todos breadcrumb`}>
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">
                <T>Todos</T>
              </h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          <div className="min-w-0 flex-1" />
          {environments.length > 1 && environmentId !== null ? (
            <Select
              value={environmentId}
              onValueChange={(next) => {
                const environment = environments.find(
                  (candidate) => candidate.environmentId === next,
                );
                if (environment) pick(environment.environmentId);
              }}
            >
              <SelectTrigger
                size="sm"
                className="w-auto max-w-56"
                aria-label={gt({ context: "the T3 Code server whose todos show" })`Todos from`}
              >
                <SelectValue>
                  {
                    environments.find((environment) => environment.environmentId === environmentId)
                      ?.label
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {environments.map((environment) => (
                  <SelectItem key={environment.environmentId} value={environment.environmentId}>
                    {environment.label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          ) : null}
          <ToggleGroup
            aria-label={gt`Space`}
            value={[space]}
            onValueChange={(next) => {
              const value = SPACES.find((candidate) => candidate === next[0]);
              if (value) setSpace(value);
            }}
          >
            <Toggle value="all">
              <T context="filter: every todo space">All</T>
            </Toggle>
            <Toggle value="personal">
              <T>Personal</T>
            </Toggle>
            <Toggle value="work">
              <T>Work</T>
            </Toggle>
          </ToggleGroup>
        </WorkspacePageHeader>

        <div className="flex min-h-0 flex-1 flex-col border-t">
          {environmentId === null ? (
            <Message>
              <T>Connect to an environment to see your todos.</T>
            </Message>
          ) : (
            <TodosContent key={environmentId} environmentId={environmentId} space={space} />
          )}
        </div>
      </div>
    </SidebarInset>
  );
}
