import { createFileRoute } from "@tanstack/react-router";

import { TODO_VIEWS, TodosPage, type TodoView } from "../vex/todos/TodosPage";

export const Route = createFileRoute("/_chat/todos")({
  validateSearch: (search: Record<string, unknown>): { view?: TodoView } => {
    const view = TODO_VIEWS.find((candidate) => candidate === search.view);
    return view ? { view } : {};
  },
  component: TodosPage,
});
