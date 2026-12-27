import type { Todo } from "@t3tools/contracts/todo";
import { useGT } from "gt-react";

import { createLiveRegion } from "~/hooks/useLiveRegion";

import type { TodoActions } from "./todoActions";

const region = createLiveRegion();
const attachRegion = region.attach;

/** Where keyboard moves are spoken; the page and the panel each render one. */
export function TodoAnnouncer() {
  return <div ref={attachRegion} aria-live="polite" className="sr-only" />;
}

/** Puts focus back on a todo's card, so the keyboard picks up where it was. */
export const focusTodo = (id: Todo["id"]) =>
  document.querySelector<HTMLElement>(`[data-todo-open="${CSS.escape(id)}"]`)?.focus();

export type TodoNudge = (todo: Todo, direction: "up" | "down") => void;

/**
 * Moves a todo one place up or down in the list it is shown in, read from the page so it follows
 * whatever order that list uses, and says where it landed.
 */
export function useTodoNudge(todos: ReadonlyArray<Todo>, actions: TodoActions): TodoNudge {
  const gt = useGT();
  return (todo, direction) => {
    const list = document.querySelector(`[data-todo-open="${CSS.escape(todo.id)}"]`)?.closest("ul");
    if (!list) return;
    const order = [...list.querySelectorAll<HTMLElement>("[data-todo-open]")]
      .filter((button) => button.closest("ul") === list)
      .flatMap((button) => todos.filter((other) => other.id === button.dataset.todoOpen));
    const at = order.findIndex((other) => other.id === todo.id);
    const step = direction === "up" ? -1 : 1;
    const near = order[at + step];
    if (at === -1 || near === undefined) return;
    const far = order[at + step * 2];
    const rank = far ? (near.rank + far.rank) / 2 : near.rank + (near.rank - todo.rank || step);
    actions.reorder(todo, rank);
    requestAnimationFrame(() => focusTodo(todo.id));
    region.announce(
      gt`${{ title: todo.title }}, position ${{ position: at + step + 1 }} of ${{ total: order.length }}`,
    );
  };
}
