import type { TodoState } from "@t3tools/contracts";
import { T } from "gt-react";
import type { ReactNode } from "react";

import { ListRow } from "./TodoBits";
import { cardsIn, type TodoViewProps } from "./todoState";

type Moves = ReadonlyArray<{ readonly to: TodoState; readonly label: ReactNode }>;

export const INBOX_MOVES: Moves = [
  { to: "today", label: <T context="todo list column">Today</T> },
  { to: "next", label: <T context="todo list column">Next</T> },
  { to: "later", label: <T context="todo list column">Later</T> },
  { to: "letgo", label: <T context="todo list column">Let go</T> },
];

const LATER_MOVES: Moves = [
  { to: "next", label: <T context="todo list column">Next</T> },
  { to: "today", label: <T context="todo list column">Today</T> },
  { to: "letgo", label: <T context="todo list column">Let go</T> },
];

const LETGO_MOVES: Moves = [{ to: "later", label: <T>Bring back</T> }];

export function TodoSection({
  title,
  empty,
  state,
  moves,
  newestFirst = false,
  todos,
  showSpace,
  canEdit,
  openId,
  onOpen,
  onSave,
}: TodoViewProps & {
  readonly title?: ReactNode;
  readonly empty?: ReactNode;
  readonly state: TodoState;
  readonly moves: Moves;
  readonly newestFirst?: boolean;
}) {
  const inOrder = cardsIn(todos, state);
  const rows = newestFirst ? inOrder.toReversed() : inOrder;
  if (rows.length === 0) {
    return empty ? (
      <p className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
        {empty}
      </p>
    ) : null;
  }
  return (
    <section className="flex flex-col gap-2">
      {title ? (
        <h2 className="flex items-baseline gap-2 text-sm font-semibold text-muted-foreground">
          {title}
          <span className="text-xs font-normal tabular-nums">{rows.length}</span>
        </h2>
      ) : null}
      <ul className="flex flex-col gap-2">
        {rows.map((todo) => (
          <ListRow
            key={todo.id}
            todo={todo}
            todos={todos}
            showSpace={showSpace}
            selected={todo.id === openId}
            canEdit={canEdit}
            moves={moves}
            onOpen={onOpen}
            onSave={onSave}
          />
        ))}
      </ul>
    </section>
  );
}

/** Everything newly added, newest first, each with one-click sorting. */
export function TodosInbox(props: TodoViewProps) {
  return (
    <div className="flex w-full max-w-3xl flex-col gap-6 px-5 sm:px-6">
      <TodoSection
        {...props}
        state="inbox"
        moves={INBOX_MOVES}
        newestFirst
        empty={<T>Inbox is clear. Anything you or an agent adds lands here first.</T>}
      />
    </div>
  );
}

/** Parked todos, and under them the ones let go, so neither is a one-way door. */
export function TodosLater(props: TodoViewProps) {
  return (
    <div className="flex w-full max-w-3xl flex-col gap-6 px-5 sm:px-6">
      <TodoSection
        {...props}
        state="later"
        moves={LATER_MOVES}
        empty={<T>Nothing parked for later.</T>}
      />
      <TodoSection
        {...props}
        title={<T context="todo list column">Let go</T>}
        state="letgo"
        moves={LETGO_MOVES}
        newestFirst
      />
    </div>
  );
}
