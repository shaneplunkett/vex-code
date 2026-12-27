import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Todo, TodoSaveInput, TodoState } from "@t3tools/contracts/todo";
import { useMessages } from "gt-react";
import { useState } from "react";

import { useAtomCommand } from "~/state/use-atom-command";

import {
  byRank,
  isClosed,
  restoreInputs,
  saveTodo,
  snapshotOf,
  TODO_MOVED_LABEL,
  type TodoSnapshot,
} from "./todoState";
import { focusTodo } from "./todoNudge";
import { useStartTodoThread } from "./todoThread";
import { offerUndo } from "./todoUndo";

interface Placed {
  readonly state: TodoState;
  readonly rank: number;
  /** The version it was dropped from; once the server sends a newer one, the drop is done. */
  readonly from: string;
}

/**
 * Everything the person can do to a todo, in one place for the page and the panel. A drop shows
 * where it landed at once, and a move offers Undo that also puts its subtasks back.
 */
export function useTodoActions(environmentId: EnvironmentId, todos: ReadonlyArray<Todo>) {
  const m = useMessages();
  const run = useAtomCommand(saveTodo);
  const [placed, setPlaced] = useState<ReadonlyMap<Todo["id"], Placed>>(new Map());

  const save = (input: TodoSaveInput) => run({ environmentId, input });
  const startThread = useStartTodoThread(environmentId, todos);

  const place = (todo: Todo, state: TodoState, rank: number) =>
    setPlaced((current) => {
      const next = new Map(
        [...current].filter(([id, entry]) =>
          todos.some((other) => other.id === id && other.updatedAt === entry.from),
        ),
      );
      next.set(todo.id, { state, rank, from: todo.updatedAt });
      return next;
    });
  const unplace = (todo: Todo) =>
    setPlaced((current) => {
      const next = new Map(current);
      next.delete(todo.id);
      return next;
    });

  const restore = async (snapshot: TodoSnapshot) => {
    for (const input of restoreInputs(snapshot)) await save(input);
  };

  const undoable = (todo: Todo, state: TodoState, snapshot: TodoSnapshot) =>
    offerUndo({
      label: m(TODO_MOVED_LABEL[state]),
      title: todo.title,
      onAction: () => void restore(snapshot),
    });

  /** Moves a todo to another place, last there unless `rank` says where, and offers Undo. */
  const move = async (todo: Todo, state: TodoState, rank?: number, plannedAt?: string | null) => {
    const snapshot = snapshotOf(todos, todo);
    if (rank !== undefined) place(todo, state, rank);
    const result = await save({
      id: todo.id,
      state,
      ...(rank === undefined ? {} : { rank }),
      ...(plannedAt === undefined ? {} : { plannedAt }),
    });
    if (result._tag !== "Success") {
      unplace(todo);
      return;
    }
    if (state !== todo.state) undoable(todo, state, snapshot);
  };

  const setDoing = async (todo: Todo, doing: boolean) => {
    const result = await save({ id: todo.id, doing });
    // Pinning moves the card to a different list, replacing the button that had focus.
    if (result._tag === "Success") requestAnimationFrame(() => focusTodo(todo.id));
  };

  const reorder = async (todo: Todo, rank: number) => {
    place(todo, todo.state, rank);
    const result = await save({ id: todo.id, rank });
    if (result._tag !== "Success") unplace(todo);
  };

  /** Ticking finishes it; unticking puts it back beside its parent, or in Next. */
  const toggleDone = (todo: Todo) => {
    if (todo.state !== "done") return move(todo, "done");
    const parent = todos.find((other) => other.id === todo.parentId);
    return move(todo, parent && !isClosed(parent.state) ? parent.state : "next");
  };

  /** The list with every drop still on its way to the server already in place. */
  const view = (list: ReadonlyArray<Todo>) => {
    if (placed.size === 0) return list;
    return list
      .map((todo) => {
        const entry = placed.get(todo.id);
        return entry && entry.from === todo.updatedAt
          ? { ...todo, state: entry.state, rank: entry.rank }
          : todo;
      })
      .toSorted(byRank);
  };

  return {
    environmentId,
    save: (input: TodoSaveInput) => void save(input),
    move: (todo: Todo, state: TodoState, rank?: number) => void move(todo, state, rank),
    schedule: (todo: Todo, at: string | null) => void move(todo, "today", undefined, at),
    reorder: (todo: Todo, rank: number) => void reorder(todo, rank),
    toggleDone: (todo: Todo) => void toggleDone(todo),
    setDoing: (todo: Todo, doing: boolean) => void setDoing(todo, doing),
    /** Opens a draft about it; nothing is written to the todo. */
    startThread,
    view,
  };
}

export type TodoActions = ReturnType<typeof useTodoActions>;
