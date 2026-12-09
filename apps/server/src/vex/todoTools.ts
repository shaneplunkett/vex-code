import { OrchestratorMcpFailure, Todo, TodoId, TodoSaveInput } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";
import { Tool, Toolkit } from "effect/ai";

import * as McpInvocationContext from "../mcp/McpInvocationContext.ts";
import * as McpToolAccess from "../mcp/McpToolAccess.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as Todos from "./todos.ts";

const shared = {
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    Todos.Todos,
    McpInvocationContext.McpInvocationContext,
    // Writes check that the calling thread is live.
    ThreadManagementService.ThreadManagementService,
  ],
};

/** One line of the list. Notes, links and activity are read one todo at a time. */
const SUMMARY_FIELDS = [
  "id",
  "title",
  "state",
  "space",
  "due",
  "waitingOn",
  "doing",
  "parentId",
] as const;
const TodoSummary = Schema.Struct(Struct.pick(Todo.fields, SUMMARY_FIELDS));
const summary = (todo: Todo) => Struct.pick(todo, SUMMARY_FIELDS);
/** The board's drag order and the linked project are the person's to set; agents leave them be. */
const PERSON_ONLY = ["rank", "projectId"] as const;
const TodoFull = Schema.Struct(Struct.omit(Todo.fields, PERSON_ONLY));
const full = (todo: Todo) => Struct.omit(todo, PERSON_ONLY);
const TodoToolSaveInput = Schema.Struct(Struct.omit(TodoSaveInput.fields, PERSON_ONLY));

const TodoListTool = Tool.make("todo_list", {
  ...shared,
  description:
    "List the user's todos: their own to-do list on T3 Code's Todos page. One short row each, with no notes, links or comments; a subtask is a row with `parentId`. Lists the open ones unless `state` names one. The user sees an id as `#14`. Use `todo_get` for one todo in full.",
  parameters: Schema.Struct({
    state: Schema.optionalKey(Todo.fields.state),
    space: Schema.optionalKey(
      Todo.fields.space.annotate({ description: "Leave out for both spaces." }),
    ),
  }),
  success: Schema.Struct({ todos: Schema.Array(TodoSummary) }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false);

const TodoGetTool = Tool.make("todo_get", {
  ...shared,
  description:
    "Read one of the user's todos in full: notes, links, its activity and its subtasks. An activity entry is a move (`to`), a comment, or with neither, the todo being added.",
  parameters: Schema.Struct({ id: TodoId }),
  success: Schema.Struct({ todo: TodoFull, subtasks: Schema.Array(TodoSummary) }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false);

const TodoSaveTool = Tool.make("todo_save", {
  ...shared,
  description:
    "Add or change one of the user's todos. Without `id` it adds one: give `title`. Without `state`, a new todo lands in `inbox` and a subtask beside its parent. With `id` it changes only the fields you give; `links` replaces the whole list, and a link is a reference the user can open. `due` is `YYYY-MM-DD`. To break a big todo down, add todos with `parentId` set to it: each subtask is one small, concrete action with its own state, notes and due date, and subtasks go one level deep. `comment` adds a dated comment: use it to record what changed or what you found, and keep `notes` for the standing description. Use this when the user asks to note, add, move or finish a todo. To run an agent later, use `schedule_task` instead.",
  parameters: TodoToolSaveInput,
  success: TodoSummary,
}).annotate(Tool.Destructive, false);

export const TodoToolkit = Toolkit.make(TodoListTool, TodoGetTool, TodoSaveTool);

const failure = (error: Todos.TodoSaveError) =>
  new OrchestratorMcpFailure({
    code: error._tag === "TodoStoreError" ? "orchestration_error" : "invalid_request",
    message: error.message,
  });

export const layer = McpToolAccess.toLayer(TodoToolkit, {
  todo_list: McpToolAccess.reads(({ state, space }) =>
    Effect.gen(function* () {
      const todos = yield* Todos.Todos;
      const listed = yield* todos.list().pipe(Effect.mapError(failure));
      return {
        todos: listed
          .filter(
            (todo) =>
              (state === undefined
                ? todo.state !== "done" && todo.state !== "letgo"
                : todo.state === state) &&
              (space === undefined || todo.space === space),
          )
          .map(summary),
      };
    }),
  ),
  todo_get: McpToolAccess.reads(({ id }) =>
    Effect.gen(function* () {
      const todos = yield* Todos.Todos;
      const { todo, subtasks } = yield* todos.get(id).pipe(Effect.mapError(failure));
      return { todo: full(todo), subtasks: subtasks.map(summary) };
    }),
  ),
  todo_save: McpToolAccess.writes(
    (input) =>
      Effect.gen(function* () {
        const todos = yield* Todos.Todos;
        return yield* todos
          .save(input, "agent")
          .pipe(Effect.map(summary), Effect.mapError(failure));
      }),
    // An agent in a linked environment keeps the same list as one here.
    { linkedCallers: "allowed" },
  ),
});
