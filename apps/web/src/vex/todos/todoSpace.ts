import type { TodoSpace } from "@t3tools/contracts/todo";
import * as Schema from "effect/Schema";

import { useLocalStorage } from "~/hooks/useLocalStorage";

export const SPACE_FILTERS = ["all", "personal", "work"] as const;
export type SpaceFilter = TodoSpace | "all";

const TODOS_SPACE_KEY = "t3code:vex-todos-space";
const SpaceFilterSchema = Schema.Literals(SPACE_FILTERS);

/** One filter for the page and every panel, remembered, so a list never changes space on its own. */
export function useTodoSpaceFilter() {
  return useLocalStorage(TODOS_SPACE_KEY, "all", SpaceFilterSchema);
}

export const filterSpace = <T extends { readonly space: TodoSpace }>(
  todos: ReadonlyArray<T>,
  space: SpaceFilter,
) => (space === "all" ? todos : todos.filter((todo) => todo.space === space));
