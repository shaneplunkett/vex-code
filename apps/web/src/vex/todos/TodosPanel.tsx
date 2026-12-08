import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, Todo } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { useEnvironmentQuery } from "~/state/query";

import { CountBadge, QuickAdd, SpaceFilterToggle, StateDot, TodoNumber } from "./TodoBits";
import { ParentHeader, ROW_RULES, TodayCard } from "./TodoCards";
import { cn } from "~/lib/utils";
import { TodoDetail } from "./TodoDetail";
import { TodoSection } from "./TodosList";
import { useTodoActions } from "./todoActions";
import { SortableTodos } from "./todoDnd";
import { useTodosEnvironment } from "./todoEnvironment";
import { handleTodoKeys } from "./todoKeys";
import { TodoKeysSheet } from "./TodoKeysSheet";
import { focusTodo, TodoAnnouncer, useTodoNudge } from "./todoNudge";
import { TodoUndoBar } from "./todoUndo";
import { filterSpace, useTodoSpaceFilter } from "./todoSpace";
import { cardsIn, saveTodo, todosLive, type TodoOpenOptions } from "./todoState";

function Message({ children }: { readonly children: React.ReactNode }) {
  return <p className="px-4 pt-6 text-sm text-muted-foreground">{children}</p>;
}

function PanelContent({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const query = useEnvironmentQuery(todosLive({ environmentId, input: {} }));
  const canEdit = useAtomValue(saveTodo.permissionAtom(environmentId));
  const { pick } = useTodosEnvironment();
  const [space, setSpace] = useTodoSpaceFilter();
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
  const back = () => {
    setOpened(null);
    // The list renders again on the next frame; focus waits for the card to be there.
    if (open) requestAnimationFrame(() => focusTodo(open.id));
  };
  const keys = { todos, actions, inbox: true, onOpen, nudge, onHelp: () => setKeysOpen(true) };

  if (open) {
    return (
      <div
        className="flex flex-col gap-2 px-4 pt-2 pb-8"
        onKeyDown={(event) => handleTodoKeys(event, { ...keys, onClose: back })}
      >
        <div className="flex h-8 items-center justify-between gap-2">
          <Button size="xs" variant="ghost-muted" onClick={back}>
            <ArrowLeftIcon />
            <T context="button: back to the todo list">Back</T>
          </Button>
          <TodoNumber todo={open} />
        </div>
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
    );
  }

  const today = cardsIn(todos, "today");
  const landing = space === "all" ? "personal" : space;
  const card = {
    todos,
    showSpace: space === "all",
    canEdit,
    actions,
    onOpen,
    nudge,
  };
  const fullBoard = (
    <Button
      size="xs"
      variant="ghost"
      render={<Link to="/todos" />}
      onClick={() => pick(environmentId)}
    >
      <T>Open the full board</T>
      <ArrowRightIcon />
    </Button>
  );

  return (
    <div
      className="flex flex-col gap-4 px-4 pt-3 pb-8"
      onKeyDown={(event) => handleTodoKeys(event, { ...keys, onClose: null })}
    >
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <SpaceFilterToggle value={space} onChange={setSpace} />
          <span className="flex items-center gap-1">
            {fullBoard}
            <TodoKeysSheet open={keysOpen} onOpenChange={setKeysOpen} />
          </span>
        </div>
        <QuickAdd
          placeholder={gt`Add to Inbox…`}
          label={gt`Add to Inbox`}
          place={gt`Inbox`}
          space={space}
          disabled={!canEdit}
          onAdd={(title, landsIn) => actions.save({ title, space: landsIn })}
        />
      </div>
      <section className="flex flex-col gap-1">
        <h2 className="flex h-8 items-center gap-2 text-sm font-semibold">
          <StateDot state="today" />
          <T context="todo list column">Today</T>
          <CountBadge count={today.length} />
        </h2>
        {today.length === 0 ? (
          <p className="rounded-lg border border-dashed border-foreground/15 px-3 py-6 text-center text-xs text-balance text-muted-foreground">
            <T>Nothing for today yet. Press T on an Inbox todo, or pick one on the board.</T>
          </p>
        ) : (
          <SortableTodos
            items={today}
            todos={todos}
            disabled={!canEdit}
            className={cn("-mx-3 flex flex-col sm:mx-0", ROW_RULES)}
            onReorder={actions.reorder}
            renderItem={(todo, drag, grouped) => (
              <TodayCard
                {...card}
                todo={todo}
                shape="row"
                nested={grouped}
                selected={false}
                drag={drag}
              />
            )}
            renderHeader={(parent) => (
              <ParentHeader parent={parent} todos={todos} onOpen={onOpen} />
            )}
            renderOverlay={(todo) => (
              <TodayCard {...card} todo={todo} selected={false} subtasksOpen={false} />
            )}
          />
        )}
      </section>
      <TodoSection
        {...card}
        landing={landing}
        openId={null}
        title={<T context="todo list column">Inbox</T>}
        state="inbox"
        newestFirst
      />
      <TodoAnnouncer />
      <TodoUndoBar className="sticky bottom-4 flex h-0 items-end justify-center" />
    </div>
  );
}

/** The thread's own server's list, which is the one its agent changes, cut down to Today and Inbox. */
export function TodosPanel({ environmentId }: { readonly environmentId: EnvironmentId }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-background">
      <PanelContent key={environmentId} environmentId={environmentId} />
    </div>
  );
}
