import type { Todo } from "@t3tools/contracts/todo";
import type { KeyboardEvent } from "react";

import { moveTodo } from "./TodoCards";
import type { TodoActions } from "./todoActions";
import type { TodoNudge } from "./todoNudge";
import { isClosed, type TodoOpenOptions } from "./todoState";

const MOVE_KEYS = {
  i: "inbox",
  t: "today",
  n: "next",
  l: "later",
  w: "waiting",
  g: "letgo",
} as const;

/**
 * Keys for whoever has a todo focused: j and k move between todos, x ticks one, i, t, n, l, w and g
 * send it to Inbox, Today, Next, Later, Waiting or Let go, s starts or stops it, c starts a thread
 * about it, Alt with an arrow moves it, e or F2 renames it. "/" goes to the add field and "?" lists
 * them all. Escape leaves a field first, then closes the details.
 */
export function handleTodoKeys(
  event: KeyboardEvent<HTMLElement>,
  {
    todos,
    actions,
    inbox,
    onOpen,
    onClose,
    onHelp,
    nudge,
  }: {
    readonly todos: ReadonlyArray<Todo>;
    readonly actions: TodoActions;
    readonly inbox: boolean;
    readonly onOpen: (id: Todo["id"], options?: TodoOpenOptions) => void;
    readonly onClose: (() => void) | null;
    readonly onHelp: () => void;
    readonly nudge: TodoNudge;
  },
) {
  // Menus and pickers render outside this element; their keys are theirs.
  if (event.defaultPrevented || !(event.target instanceof HTMLElement)) return;
  if (!event.currentTarget.contains(event.target)) return;
  const target = event.target;
  if (event.key === "Escape") {
    if (target.matches("input, textarea")) {
      event.preventDefault();
      target.blur();
      return;
    }
    if (onClose) {
      event.preventDefault();
      onClose();
    }
    return;
  }
  const typing = target.matches("input, textarea, [contenteditable]");
  if (event.key === "?" && !typing) {
    event.preventDefault();
    onHelp();
    return;
  }
  if (event.key === "/" && !typing) {
    // The page keeps a phone-sized add field too; only the one on screen has a layout box.
    const field = [
      ...event.currentTarget.querySelectorAll<HTMLElement>("[data-todo-add] input"),
    ].find((input) => input.offsetParent !== null);
    if (field === undefined) return;
    event.preventDefault();
    field.focus();
    return;
  }
  const id = target.dataset.todoOpen;
  const todo = id === undefined ? undefined : todos.find((candidate) => candidate.id === id);
  if (todo === undefined || event.metaKey || event.ctrlKey) return;
  if (event.altKey) {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    nudge(todo, event.key === "ArrowUp" ? "up" : "down");
    return;
  }
  const all = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-todo-open]")];
  const at = all.indexOf(target);
  const key = event.key.toLowerCase();
  if (key === "j" || key === "k") {
    event.preventDefault();
    all[key === "j" ? at + 1 : at - 1]?.focus();
  } else if (key === "e" || key === "f2") {
    event.preventDefault();
    target.closest("li")?.querySelector<HTMLElement>("[data-todo-rename]")?.click();
  } else if (key === "x") {
    event.preventDefault();
    actions.toggleDone(todo);
  } else if (key === "c") {
    event.preventDefault();
    actions.startThread(todo);
  } else if (key === "s" && !isClosed(todo.state)) {
    event.preventDefault();
    actions.setDoing(todo, !todo.doing);
  } else if (
    (key === "i" || key === "t" || key === "n" || key === "l" || key === "w" || key === "g") &&
    todo.state !== MOVE_KEYS[key]
  ) {
    event.preventDefault();
    if (inbox) (all[at + 1] ?? all[at - 1])?.focus();
    moveTodo({ todo, actions, onOpen }, MOVE_KEYS[key]);
  }
}
