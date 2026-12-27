import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Todo } from "@t3tools/contracts/todo";
import { getRouteApi } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { XIcon } from "lucide-react";
import { useState } from "react";

import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "~/components/WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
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
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useEnvironmentQuery } from "~/state/query";

import { CountBadge, QuickAdd, SpaceFilterToggle, TodoNumber } from "./TodoBits";
import { TodoCalendarControl } from "./TodoCalendar";
import { TodoDetail } from "./TodoDetail";
import { TodosBoard } from "./TodosBoard";
import { TodosInbox, TodosLater } from "./TodosList";
import { useTodoActions } from "./todoActions";
import { handleTodoKeys } from "./todoKeys";
import { TodoKeysSheet } from "./TodoKeysSheet";
import { focusTodo, TodoAnnouncer, useTodoNudge } from "./todoNudge";
import { offerUndo, TodoUndoBar } from "./todoUndo";
import { useTodosEnvironment } from "./todoEnvironment";
import { filterSpace, useTodoSpaceFilter, type SpaceFilter } from "./todoSpace";
import { cardsIn, saveTodo, todayLabel, todosLive, type TodoOpenOptions } from "./todoState";

/** Somewhere with nothing to press: not a card, a control, a field or a menu. */
const closeOnClick = (target: EventTarget) =>
  target instanceof Element &&
  target.closest("button, a, input, textarea, [role], li, [data-todo-add]") === null;

export const TODO_VIEWS = ["board", "inbox", "later"] as const;
export type TodoView = (typeof TODO_VIEWS)[number];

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
  const [opened, setOpened] = useState<{
    readonly id: Todo["id"];
    readonly askWhy: boolean;
  } | null>(null);
  const actions = useTodoActions(environmentId, query.data?.todos ?? []);
  const todos = actions.view(filterSpace(query.data?.todos ?? [], space));
  const nudge = useTodoNudge(todos, actions);
  const [keysOpen, setKeysOpen] = useState(false);

  if (query.data === null) {
    return <Message>{query.error ?? <T>Loading your todos…</T>}</Message>;
  }

  const open = todos.find((todo) => todo.id === opened?.id) ?? null;
  const onOpen = (id: Todo["id"], options?: TodoOpenOptions) =>
    setOpened({ id, askWhy: options?.askWhy ?? false });
  const close = () => {
    setOpened(null);
    if (open) focusTodo(open.id);
  };
  const landing = space === "all" ? "personal" : space;
  const count = (state: Todo["state"]) => cardsIn(todos, state).length;
  const props = {
    todos,
    showSpace: space === "all",
    canEdit,
    openId: open?.id ?? null,
    onOpen,
    actions,
    nudge,
    landing,
  };
  const inboxCount = count("inbox");
  const laterCount = count("later");
  const addPlaceholder = view === "later" ? gt`Add to Later…` : gt`Add to Inbox…`;
  const addPlace = view === "later" ? gt`Later` : gt`Inbox`;
  const addLabel = view === "later" ? gt`Add to Later` : gt`Add to Inbox`;
  const viewName = {
    board: gt({ context: "todo list view" })`Board`,
    inbox: gt({ context: "todo list column" })`Inbox`,
    later: gt({ context: "todo list column" })`Later`,
  }[view];
  /** Away from Inbox, the bar says where the new todo went, with a way to go and see it. */
  const add = (title: string, landsIn: Todo["space"]) => {
    if (view === "later") {
      actions.save({ title, state: "later", space: landsIn });
      return;
    }
    actions.save({ title, space: landsIn });
    if (view === "inbox") return;
    offerUndo({
      label: gt`Added to Inbox`,
      title,
      action: gt({ context: "button: go to the Inbox to see a todo just added" })`Show`,
      onAction: () => {
        setOpened(null);
        void navigate({ search: { view: "inbox" }, replace: true });
      },
    });
  };
  const today = todayLabel();
  const shortToday = todayLabel(true);

  return (
    <div
      className="relative flex min-h-0 flex-1"
      onKeyDown={(event) =>
        handleTodoKeys(event, {
          todos,
          actions,
          inbox: view === "inbox",
          onOpen,
          onClose: open ? close : null,
          onHelp: () => setKeysOpen(true),
          nudge,
        })
      }
    >
      {/* A click on the page's empty space puts details away, as Escape does. */}
      <div
        className="scrollbar-gutter-both min-w-0 flex-1 overflow-y-auto"
        onClick={(event) => {
          if (open && closeOnClick(event.target)) close();
        }}
      >
        <div
          className={cn(
            "flex min-h-full flex-col gap-5 pt-5 max-sm:gap-3 max-sm:pt-3",
            // The board's lanes run down to the window's foot.
            view === "board" ? "pb-1" : "pb-10",
          )}
        >
          <div className="flex w-full flex-col gap-3 px-3 sm:px-6">
            <div className="flex items-center gap-3">
              <h2 className="sr-only">{viewName}</h2>
              <ToggleGroup
                aria-label={gt`View`}
                size="sm"
                value={[view]}
                onValueChange={(next) => {
                  const value = TODO_VIEWS.find((candidate) => candidate === next[0]);
                  if (!value) return;
                  setOpened(null);
                  void navigate({ search: { view: value }, replace: true });
                }}
              >
                <Toggle value="inbox">
                  <T context="todo list column">Inbox</T>
                  {inboxCount > 0 ? <CountBadge count={inboxCount} /> : null}
                </Toggle>
                <Toggle value="board">
                  <T context="todo list view">Board</T>
                </Toggle>
                <Toggle value="later">
                  <T context="todo list column">Later</T>
                  {laterCount > 0 ? <CountBadge count={laterCount} /> : null}
                </Toggle>
              </ToggleGroup>
              {view === "board" ? (
                // The empty first item lets a date that won't fit wrap out of sight, never cut.
                <p className="flex h-5 min-w-0 flex-wrap overflow-hidden text-sm whitespace-nowrap text-muted-foreground">
                  <span aria-hidden className="h-5" />
                  <span className="max-sm:hidden">{today}</span>
                  <span className="sm:hidden">{shortToday}</span>
                </p>
              ) : null}
              <TodoKeysSheet open={keysOpen} onOpenChange={setKeysOpen} />
            </div>
            {view === "board" ? (
              <QuickAdd
                size="lg"
                className="w-full max-sm:hidden"
                placeholder={addPlaceholder}
                place={addPlace}
                label={addLabel}
                space={space}
                disabled={!canEdit}
                onAdd={add}
              />
            ) : (
              <QuickAdd
                size="lg"
                className="w-full max-w-3xl max-sm:hidden"
                placeholder={addPlaceholder}
                place={addPlace}
                label={addLabel}
                space={space}
                disabled={!canEdit}
                onAdd={add}
              />
            )}
            <QuickAdd
              className="w-full sm:hidden"
              placeholder={addPlaceholder}
              place={addPlace}
              label={addLabel}
              space={space}
              disabled={!canEdit}
              onAdd={add}
            />
          </div>
          {view === "board" ? <TodosBoard {...props} landing={landing} /> : null}
          {view === "inbox" ? <TodosInbox {...props} /> : null}
          {view === "later" ? <TodosLater {...props} /> : null}
        </div>
        <TodoAnnouncer />
        <TodoUndoBar className="absolute inset-x-0 bottom-6 flex justify-center px-4" />
      </div>

      {open ? (
        <>
          {/* On the true-black canvas a box shadow cannot show, so a shade falls left from the drawer instead. */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 end-104 z-40 hidden w-12 bg-linear-to-l from-background/90 to-transparent dark:lg:block"
          />
          <aside
            aria-label={gt`Todo details`}
            // A drawer over the board's right end, so opening it never squeezes or folds a lane.
            className="fixed inset-0 z-40 flex flex-col overflow-y-auto bg-background lg:absolute lg:start-auto lg:w-104 lg:border-l lg:border-foreground/15 lg:shadow-2xl dark:bg-card dark:bg-linear-to-r dark:from-accent dark:to-accent dark:lg:border-foreground/20"
          >
            <div className="flex h-11 shrink-0 items-center justify-between px-5">
              {/* The number sits at the end, where the side panel's details show it too. */}
              <span className="ms-auto flex items-center gap-2">
                <TodoNumber todo={open} />
                <Button size="icon-xs" variant="ghost-muted" aria-label={gt`Close`} onClick={close}>
                  <XIcon />
                </Button>
              </span>
            </div>
            <div className="px-5 pb-10">
              <TodoDetail
                key={open.id}
                todo={open}
                todos={todos}
                canEdit={canEdit}
                actions={actions}
                onOpen={onOpen}
                askWhy={opened?.askWhy ?? false}
              />
            </div>
          </aside>
        </>
      ) : null}
    </div>
  );
}

/** One list for the person and their agents: both change it, and both see the other's changes. */
export function TodosPage() {
  const gt = useGT();
  const { environmentId, environments, pick } = useTodosEnvironment();
  const [space, setSpace] = useTodoSpaceFilter();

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
          {environmentId === null ? null : <TodoCalendarControl environmentId={environmentId} />}
          <SpaceFilterToggle value={space} onChange={setSpace} />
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
