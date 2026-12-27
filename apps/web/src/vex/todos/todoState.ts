import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "@t3tools/client-runtime/state/runtime";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import {
  type Todo,
  type TodoLink,
  type TodoSaveInput,
  type TodoState,
} from "@t3tools/contracts/todo";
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

export interface TodoOpenOptions {
  /** Puts the cursor in "Waiting on", for a todo just moved to Waiting without a reason. */
  readonly askWhy?: boolean;
}

export type TodoOpen = (id: Todo["id"], options?: TodoOpenOptions) => void;

export interface TodoViewProps {
  readonly todos: ReadonlyArray<Todo>;
  readonly showSpace: boolean;
  readonly canEdit: boolean;
  readonly openId: Todo["id"] | null;
  readonly onOpen: TodoOpen;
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

/** The same moves in the past tense, for a todo's history and the undo toast. */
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

/** One mark per place, so a status reads at a glance. A ring is not started; a filled dot is live. */
/** Each status's mark colour; the shape comes from its icon, so they read apart in greyscale. */
export const TODO_STATE_TONE = {
  inbox: "text-muted-foreground",
  next: "text-foreground/70",
  today: "text-primary",
  waiting: "text-warning",
  later: "text-muted-foreground",
  done: "text-success",
  letgo: "text-muted-foreground",
} satisfies Record<TodoState, string>;

export const isClosed = (state: TodoState) => state === "done" || state === "letgo";

export const parentOf = (todos: ReadonlyArray<Todo>, todo: Todo) =>
  todo.parentId === null ? null : (todos.find((other) => other.id === todo.parentId) ?? null);

/** The list arrives in the person's order, so a filter keeps it. */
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

/** A step in Today lives inside its parent if both are in Today. Pin the card, not a second copy. */
export function activeTodayCard(todos: ReadonlyArray<Todo>) {
  const active = todos.find((todo) => todo.doing && todo.state === "today");
  if (!active) return null;
  const parent = parentOf(todos, active);
  return parent?.state === "today" ? parent : active;
}

export const newestFirst = (todos: ReadonlyArray<Todo>) =>
  todos.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));

/** Let-go subtasks are out of the count, so letting one go never leaves a todo stuck short. */
export const subtaskProgress = (todos: ReadonlyArray<Todo>, todo: Todo) => {
  const counted = subtasksOf(todos, todo).filter((subtask) => subtask.state !== "letgo");
  return counted.length === 0
    ? null
    : `${counted.filter((subtask) => subtask.state === "done").length}/${counted.length}`;
};

export const byRank = (a: Todo, b: Todo) => a.rank - b.rank || Number(a.id) - Number(b.id);

/**
 * The rank for a todo dropped at `index` of `others`, the list as shown without it. A list shown
 * newest first runs from high rank to low.
 */
export const rankAt = (others: ReadonlyArray<Todo>, index: number, descending = false) => {
  const before = others[index - 1];
  const after = others[index];
  const step = descending ? -1 : 1;
  if (before && after) return (before.rank + after.rank) / 2;
  if (before) return before.rank + step;
  if (after) return after.rank - step;
  return undefined;
};

const localDay = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");

export const todayDue = () => localDay(new Date());
/** How many todos were finished today, for the Today lane's progress. */
export const doneToday = (todos: ReadonlyArray<Todo>) => {
  const today = todayDue();
  return todos.filter(
    (todo) =>
      todo.state === "done" &&
      todo.parentId === null &&
      localDay(new Date(todo.updatedAt)) === today,
  ).length;
};
/** Today in words, such as "Wednesday 9 December", for a view's heading. */
export const todayLabel = (short = false) =>
  new Date().toLocaleDateString(
    undefined,
    short
      ? { weekday: "short", day: "numeric", month: "short" }
      : { weekday: "long", day: "numeric", month: "long" },
  );
export const dueInDays = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return localDay(date);
};

/** Overdue and due today stand out. A closed todo's date is only history. */
export const dueTone = (todo: Pick<Todo, "due" | "state">) => {
  if (todo.due === null || isClosed(todo.state)) return "outline";
  const today = todayDue();
  return todo.due < today ? "error" : todo.due === today ? "warning" : "outline";
};

/** `due` is a calendar day, so it is read in local time and shown in the host's regional format. */
export const dueDate = (due: string) => new Date(`${due}T00:00:00`);
export const formatDue = (due: string) =>
  dueDate(due).toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
export const dueFromDate = (date: Date) => localDay(date);

/** A pasted address becomes a link named after itself; an agent can give it a better label. */
export const linkFromText = (text: string): TodoLink => {
  const url = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  return { label: url.replace(/^https?:\/\//i, "").replace(/\/$/, "") || url, url };
};

/**
 * A link's readable name. A label someone wrote wins; a bare address is shortened to what it
 * points at, such as `SHA-429` or `owner/repo#12`.
 */
export const linkTitle = (link: TodoLink) => {
  if (link.label !== linkFromText(link.url).label) return link.label;
  let parsed: URL;
  try {
    parsed = new URL(link.url);
  } catch {
    return link.label;
  }
  const host = parsed.hostname.replace(/^www\./, "");
  const parts = parsed.pathname.split("/").filter(Boolean);
  if (host === "github.com" && parts.length >= 4 && ["pull", "issues"].includes(parts[2]!)) {
    return `${parts[0]}/${parts[1]}#${parts[3]}`;
  }
  if (host === "linear.app" && parts[1] === "issue" && parts[2]) return parts[2];
  if (host === "docs.google.com") return host;
  const last = parts.at(-1);
  return last ? `${host} › ${decodeURIComponent(last)}` : host;
};

export const safeHref = (url: string) => (/^https?:\/\//i.test(url) ? url : null);

/** What a move changes, so it can be put back: the todo and each of its subtasks. */
export type TodoSnapshot = ReadonlyArray<
  Pick<Todo, "id" | "state" | "doing" | "rank" | "waitingOn" | "plannedAt">
>;

export const snapshotOf = (todos: ReadonlyArray<Todo>, todo: Todo): TodoSnapshot =>
  [todo, ...subtasksOf(todos, todo)].map(({ id, state, doing, rank, waitingOn, plannedAt }) => ({
    id,
    state,
    doing,
    rank,
    waitingOn,
    plannedAt: plannedAt ?? null,
  }));

/** The saves that put a snapshot back, parent first so its subtasks land after it moves. */
export const restoreInputs = (snapshot: TodoSnapshot): ReadonlyArray<TodoSaveInput> =>
  snapshot.map(({ id, state, doing, rank, waitingOn, plannedAt }) => ({
    id,
    state,
    rank,
    waitingOn,
    plannedAt: plannedAt ?? null,
    ...(doing ? { doing } : {}),
  }));
