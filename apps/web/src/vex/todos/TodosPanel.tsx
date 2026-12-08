import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, Todo, TodoSaveInput } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { ArrowLeftIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";

import { QuickAdd, TodayCard, TodoDetail, TodoNumber } from "./TodoBits";
import { INBOX_MOVES, TodoSection } from "./TodosList";
import { cardsIn, saveTodo, todosLive } from "./todoState";

function Message({ children }: { readonly children: React.ReactNode }) {
  return <p className="px-4 pt-6 text-sm text-muted-foreground">{children}</p>;
}

function PanelContent({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const query = useEnvironmentQuery(todosLive({ environmentId, input: {} }));
  const canEdit = useAtomValue(saveTodo.permissionAtom(environmentId));
  const save = useAtomCommand(saveTodo);
  const [openId, setOpenId] = useState<Todo["id"] | null>(null);

  if (query.data === null) {
    return <Message>{query.error ?? <T>Loading your todos…</T>}</Message>;
  }

  const todos = query.data.todos;
  const open = todos.find((todo) => todo.id === openId) ?? null;
  const onSave = (input: TodoSaveInput) => void save({ environmentId, input });

  if (open) {
    return (
      <div className="flex flex-col gap-3 px-4 pt-3 pb-8">
        <div className="flex items-center gap-2">
          <Button size="xs" variant="ghost-muted" onClick={() => setOpenId(null)}>
            <ArrowLeftIcon />
            <T context="button: back to the todo list">Back</T>
          </Button>
          <span className="flex items-baseline gap-1.5 text-xs font-medium text-muted-foreground">
            <T>Todo</T>
            <TodoNumber todo={open} />
          </span>
        </div>
        <TodoDetail
          key={open.id}
          todo={open}
          todos={todos}
          canEdit={canEdit}
          onOpen={setOpenId}
          onSave={onSave}
        />
      </div>
    );
  }

  const today = cardsIn(todos, "today");
  const card = { todos, showSpace: true, canEdit, onOpen: setOpenId, onSave };

  return (
    <div className="flex flex-col gap-5 px-4 pt-4 pb-8">
      <QuickAdd
        placeholder={gt`Add a todo…`}
        label={gt`Add to Inbox`}
        disabled={!canEdit}
        onAdd={(title) => onSave({ title })}
      />
      <section className="flex flex-col gap-2">
        <h2 className="flex items-baseline gap-2 text-sm font-semibold text-muted-foreground">
          <T context="todo list column">Today</T>
          <span className="text-xs font-normal tabular-nums">{today.length}</span>
        </h2>
        {today.length === 0 ? (
          <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
            <T>Nothing on today yet.</T>
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {today.map((todo) => (
              <TodayCard key={todo.id} {...card} todo={todo} selected={false} />
            ))}
          </ul>
        )}
      </section>
      <TodoSection
        {...card}
        openId={null}
        title={<T context="todo list column">Inbox</T>}
        state="inbox"
        moves={INBOX_MOVES}
        newestFirst
      />
      <Button className="self-start" size="xs" variant="ghost-muted" render={<Link to="/todos" />}>
        <T>Open the full board</T>
      </Button>
    </div>
  );
}

/** The same list as the Todos page, cut down to Today and Inbox so it fits beside a thread. */
export function TodosPanel() {
  const environmentId = usePrimaryEnvironmentId();
  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-background">
      {environmentId === null ? (
        <Message>
          <T>Connect to an environment to see your todos.</T>
        </Message>
      ) : (
        <PanelContent environmentId={environmentId} />
      )}
    </div>
  );
}
