import * as Schema from "effect/Schema";

import { IsoDateTime, ProjectId, TrimmedNonEmptyString } from "./baseSchemas.ts";

export * from "./todoCalendar.ts";

export const TodoId = TrimmedNonEmptyString.pipe(Schema.brand("TodoId"));
export type TodoId = typeof TodoId.Type;

/** Where a todo sits. `letgo` is dropped on purpose, kept so it can come back. */
export const TodoState = Schema.Literals([
  "inbox",
  "next",
  "today",
  "waiting",
  "later",
  "done",
  "letgo",
]);
export type TodoState = typeof TodoState.Type;

export const TodoSpace = Schema.Literals(["personal", "work"]);
export type TodoSpace = typeof TodoSpace.Type;

/** Who made a change: the person in the app, or an agent through a tool. */
export const TodoActor = Schema.Literals(["user", "agent"]);
export type TodoActor = typeof TodoActor.Type;

export const TodoLink = Schema.Struct({
  label: TrimmedNonEmptyString,
  url: TrimmedNonEmptyString,
});
export type TodoLink = typeof TodoLink.Type;

export const TodoActivity = Schema.Struct({
  at: IsoDateTime,
  by: TodoActor,
  /** The state it moved to. An entry with no `to` and no `comment` records it being added. */
  to: Schema.optionalKey(TodoState),
  comment: Schema.optionalKey(TrimmedNonEmptyString),
});
export type TodoActivity = typeof TodoActivity.Type;

/** A calendar day, `YYYY-MM-DD`, with no time or zone. */
const TodoDueDate = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/));

const PlannedAt = Schema.NullOr(
  Schema.String.check(
    Schema.isPattern(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/),
    Schema.makeFilter((value) => Number.isFinite(Date.parse(value))),
  ),
);

export const Todo = Schema.Struct({
  id: TodoId,
  title: TrimmedNonEmptyString,
  state: TodoState,
  space: TodoSpace,
  notes: Schema.String,
  due: Schema.NullOr(TodoDueDate),
  /** An instant inside a calendar gap, not a deadline. Older servers omit it. */
  plannedAt: Schema.optionalKey(PlannedAt),
  /** Why it is in `waiting`: who or what it is stuck on and what for. Free text, not only a person. */
  waitingOn: Schema.NullOr(TrimmedNonEmptyString),
  /** The one todo being worked on now; only a todo in `today` can be. */
  doing: Schema.Boolean,
  /** Set on a subtask. Subtasks go one level deep: a todo with a parent has no subtasks itself. */
  parentId: Schema.NullOr(TodoId),
  links: Schema.Array(TodoLink),
  /** The person's own order: lower comes first within a place, and among a todo's subtasks. */
  rank: Schema.Finite,
  /** The project in this todo's environment that a thread about it starts in. */
  projectId: Schema.NullOr(ProjectId),
  addedBy: TodoActor,
  activity: Schema.Array(TodoActivity),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type Todo = typeof Todo.Type;

export const TodoListInput = Schema.Struct({});
export type TodoListInput = typeof TodoListInput.Type;

export const TodoListResult = Schema.Struct({
  todos: Schema.Array(Todo),
});
export type TodoListResult = typeof TodoListResult.Type;

/** Without `id` it adds a todo and needs `title`; with one it changes only the fields given. */
export const TodoSaveInput = Schema.Struct({
  id: Schema.optionalKey(TodoId),
  title: Schema.optionalKey(TrimmedNonEmptyString),
  state: Schema.optionalKey(
    TodoState.annotate({
      description:
        "Leave out unless the user says where it goes. `waiting` is for a todo stuck on someone or something else.",
    }),
  ),
  space: Schema.optionalKey(TodoSpace),
  notes: Schema.optionalKey(Schema.String),
  due: Schema.optionalKey(Schema.NullOr(TodoDueDate)),
  plannedAt: Schema.optionalKey(
    PlannedAt.annotate({
      description:
        "Place a card in the T3 day plan at an ISO instant with offset inside a free gap today or tomorrow. Sets state to today. Null returns it to Anytime. Does not change due or Google.",
    }),
  ),
  waitingOn: Schema.optionalKey(
    Schema.NullOr(TrimmedNonEmptyString).annotate({
      description:
        'Why a todo is in `waiting`: who or what it is stuck on and what for, such as "Priya, to send the signed lease". Only give it with `state: "waiting"`, or for a todo already there.',
    }),
  ),
  doing: Schema.optionalKey(Schema.Boolean),
  /** Makes it a subtask of that todo; `null` makes a subtask a todo of its own. */
  parentId: Schema.optionalKey(Schema.NullOr(TodoId)),
  links: Schema.optionalKey(Schema.Array(TodoLink)),
  /** Where it sits among its neighbours. Left out, a todo that is added or moves goes last. */
  rank: Schema.optionalKey(Schema.Finite),
  projectId: Schema.optionalKey(Schema.NullOr(ProjectId)),
  /** Added to the todo's activity with the time and who wrote it; it is never edited after. */
  comment: Schema.optionalKey(TrimmedNonEmptyString),
});
export type TodoSaveInput = typeof TodoSaveInput.Type;

export class TodoRequestError extends Schema.TaggedError<TodoRequestError>()("TodoRequestError", {
  message: Schema.String,
}) {}
