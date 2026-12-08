import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "@t3tools/client-runtime/state/runtime";
import { WS_METHODS, type Todo, type TodoSaveInput, type TodoState } from "@t3tools/contracts";
import { msg } from "gt-react";

import { connectionAtomRuntime } from "../../connection/runtime";

/** Web and desktop only: the stock mobile app has no Todos page, so phones use the web UI. */
export const todosLive = createEnvironmentRpcSubscriptionAtomFamily(connectionAtomRuntime, {
  label: "environment-data:todos:live",
  tag: WS_METHODS.todosSubscribe,
});

export const saveTodo = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "todos:save",
  tag: WS_METHODS.todosSave,
});

export interface TodoViewProps {
  readonly todos: ReadonlyArray<Todo>;
  readonly showSpace: boolean;
  readonly canEdit: boolean;
  readonly openId: Todo["id"] | null;
  readonly onOpen: (id: Todo["id"]) => void;
  readonly onSave: (input: TodoSaveInput) => void;
}

export const TODO_STATE_LABEL = {
  inbox: msg({ context: "todo list column" })`Inbox`,
  next: msg({ context: "todo list column" })`Next`,
  today: msg({ context: "todo list column" })`Today`,
  waiting: msg({ context: "todo list column" })`Waiting`,
  later: msg({ context: "todo list column" })`Later`,
  done: msg({ context: "todo list column" })`Done`,
  letgo: msg({ context: "todo list column" })`Let go`,
} satisfies Record<TodoState, unknown>;

export const TODO_MOVE_LABEL = {
  inbox: msg("Move to Inbox"),
  next: msg("Move to Next"),
  today: msg("Move to Today"),
  waiting: msg("Move to Waiting"),
  later: msg("Move to Later"),
  done: msg("Mark as done"),
  letgo: msg("Let it go"),
} satisfies Record<TodoState, string>;

/** The same moves in the past tense, for a todo's history. */
export const TODO_MOVED_LABEL = {
  inbox: msg("Moved to Inbox"),
  next: msg("Moved to Next"),
  today: msg("Moved to Today"),
  waiting: msg("Moved to Waiting"),
  later: msg("Moved to Later"),
  done: msg("Marked as done"),
  letgo: msg("Let it go"),
} satisfies Record<TodoState, string>;

export const TODO_STATES = Object.keys(TODO_STATE_LABEL) as ReadonlyArray<TodoState>;

export const isClosed = (state: TodoState) => state === "done" || state === "letgo";

export const parentOf = (todos: ReadonlyArray<Todo>, todo: Todo) =>
  todo.parentId === null ? null : (todos.find((other) => other.id === todo.parentId) ?? null);

export const subtasksOf = (todos: ReadonlyArray<Todo>, parent: Todo) =>
  todos.filter((todo) => todo.parentId === parent.id);

/**
 * The todos that get a card of their own in a state. A subtask shows inside its parent's card,
 * and gets its own only once it is open somewhere its parent is not.
 */
export const cardsIn = (todos: ReadonlyArray<Todo>, state: TodoState) =>
  todos.filter((todo) => {
    if (todo.state !== state) return false;
    const parent = parentOf(todos, todo);
    return parent === null || (parent.state !== state && !isClosed(state));
  });

/** Let-go subtasks are out of the count, so letting one go never leaves a todo stuck short. */
export const subtaskProgress = (todos: ReadonlyArray<Todo>, todo: Todo) => {
  const counted = subtasksOf(todos, todo).filter((subtask) => subtask.state !== "letgo");
  return counted.length === 0
    ? null
    : `${counted.filter((subtask) => subtask.state === "done").length}/${counted.length}`;
};

/** `due` is a calendar day, so it is read in local time and shown in the host's regional format. */
export const formatDue = (due: string) =>
  new Date(`${due}T00:00:00`).toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
