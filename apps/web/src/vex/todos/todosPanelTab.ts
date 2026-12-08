import { msg } from "gt-react";
import { ListTodoIcon } from "lucide-react";

export const TODOS_TAB_TITLE = msg("Todos");
export const TodosTabIcon = ListTodoIcon;

/** The "Todos" entry for the right panel's add menus, where a thread offers it. */
export const todosAddActions = (onAdd: (() => void) | undefined) =>
  onAdd
    ? [
        {
          label: TODOS_TAB_TITLE,
          icon: TodosTabIcon,
          shortcut: "O",
          available: true,
          disabledReason: "",
          onClick: onAdd,
        },
      ]
    : [];
