import type { Todo, TodoSpace, TodoState } from "@t3tools/contracts/todo";
import { T, useGT, useMessages } from "gt-react";
import { ArchiveIcon, InboxIcon } from "lucide-react";
import type { ReactNode } from "react";

import { AddRow, CountBadge, StateDot } from "./TodoBits";
import { ListRow, ParentHeader, ROW_RULES, type RowMoves } from "./TodoCards";
import { cn } from "~/lib/utils";
import type { TodoActions } from "./todoActions";
import { SortableTodos } from "./todoDnd";
import type { TodoNudge } from "./todoNudge";
import { cardsIn, TODO_STATE_LABEL, type TodoViewProps } from "./todoState";

const INBOX_MOVES: RowMoves = [
  { to: "today", label: <T context="todo list column">Today</T> },
  { to: "next", label: <T context="todo list column">Next</T> },
  { to: "later", label: <T context="todo list column">Later</T> },
  { to: "letgo", label: <T context="todo list column">Let go</T> },
];

const LATER_MOVES: RowMoves = [
  { to: "next", label: <T context="todo list column">Next</T> },
  { to: "today", label: <T context="todo list column">Today</T> },
  { to: "letgo", label: <T context="todo list column">Let go</T> },
];

const LETGO_MOVES: RowMoves = [{ to: "later", label: <T>Bring back</T> }];

export interface ListProps extends TodoViewProps {
  readonly actions: TodoActions;
  readonly nudge: TodoNudge;
  /** Where a todo added at the foot of a section lands. */
  readonly landing: TodoSpace;
}

/** Inbox and the panel show the newest on top; everything else reads top to bottom. */
export function TodoSection({
  title,
  empty,
  state,
  moves,
  newestFirst = false,
  addable = false,
  ...props
}: ListProps & {
  readonly title?: ReactNode;
  readonly empty?: ReactNode;
  readonly state: TodoState;
  /** A button per place on hover; left out, rows keep to their main action and "⋯". */
  readonly moves?: RowMoves;
  readonly newestFirst?: boolean;
  /** Ends with a quiet row for adding straight to this section. */
  readonly addable?: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const { todos, canEdit, openId, actions, onOpen, nudge, landing, showSpace } = props;
  const inOrder = cardsIn(todos, state);
  const rows = newestFirst ? inOrder.toReversed() : inOrder;
  if (rows.length === 0 && !empty && !addable) return null;
  const openParentId = todos.find((todo) => todo.id === openId)?.parentId ?? null;
  const row = (todo: Todo, grouped: boolean) => ({
    ...props,
    todo,
    showSpace,
    nested: grouped,
    selected: todo.id === openId,
    related: todo.id === openParentId,
    moves,
    ...(state === "letgo" ? {} : { nudge }),
  });
  return (
    <section className="flex flex-col gap-1">
      {title ? (
        <h2 className="flex h-7 items-center gap-2 text-base font-semibold">
          <StateDot state={state} />
          {title}
          <CountBadge count={rows.length} />
        </h2>
      ) : null}
      {rows.length === 0 && empty ? (
        <p className="flex flex-col items-center gap-1 px-4 py-6 text-center text-sm text-muted-foreground">
          {empty}
        </p>
      ) : (
        <SortableTodos
          items={rows}
          todos={todos}
          disabled={!canEdit}
          descending={newestFirst}
          className={cn("-mx-3 flex flex-col sm:mx-0", ROW_RULES)}
          onReorder={actions.reorder}
          renderItem={(todo, drag, grouped) => <ListRow {...row(todo, grouped)} drag={drag} />}
          renderHeader={(parent) => <ParentHeader parent={parent} todos={todos} onOpen={onOpen} />}
          renderOverlay={(todo) => <ListRow {...row(todo, false)} selected={false} />}
        />
      )}
      {addable ? (
        <AddRow
          label={gt`Add to ${{ list: m(TODO_STATE_LABEL[state]) }}`}
          placeholder={gt`Add to ${{ list: m(TODO_STATE_LABEL[state]) }}…`}
          disabled={!canEdit}
          onAdd={(title) => actions.save({ title, state, space: landing })}
        />
      ) : null}
    </section>
  );
}

/** Lines up with the view switch and the add field above it, at the page's left edge. */
function Column({ children }: { readonly children: ReactNode }) {
  return (
    <div className="px-3 sm:px-6">
      <div className="flex max-w-3xl flex-col gap-6">{children}</div>
    </div>
  );
}

/** Everything newly added, newest first, each with one-click sorting. */
export function TodosInbox(props: ListProps) {
  return (
    <Column>
      <TodoSection
        {...props}
        state="inbox"
        moves={INBOX_MOVES}
        newestFirst
        empty={
          <>
            <InboxIcon aria-hidden className="mb-1 size-5 opacity-60" />
            <span className="font-medium text-foreground">
              <T>All sorted</T>
            </span>
            {props.showSpace ? (
              <T>Anything you or an agent adds lands here first, ready to sort.</T>
            ) : (
              <T>Nothing in this space is waiting to be sorted.</T>
            )}
          </>
        }
      />
    </Column>
  );
}

/** Parked todos, and under them the ones let go, so neither is a one-way door. */
export function TodosLater(props: ListProps) {
  return (
    <Column>
      <TodoSection
        {...props}
        state="later"
        moves={LATER_MOVES}
        empty={
          <>
            <ArchiveIcon aria-hidden className="mb-1 size-5 opacity-60" />
            <span className="font-medium text-foreground">
              <T>Nothing parked</T>
            </span>
            <T>Move a todo here when it can wait without nagging you.</T>
          </>
        }
      />
      <TodoSection
        {...props}
        title={<T context="todo list column">Let go</T>}
        state="letgo"
        moves={LETGO_MOVES}
        newestFirst
      />
    </Column>
  );
}
