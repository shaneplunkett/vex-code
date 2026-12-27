import { WS_METHODS } from "@t3tools/contracts/rpc";
import {
  Todo,
  TodoId,
  TodoRequestError,
  type TodoActivity,
  type TodoActor,
  type TodoListInput,
  type TodoListResult,
  type TodoSaveInput,
  type TodoState,
} from "@t3tools/contracts/todo";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";

import * as ServerConfig from "../config.ts";
import * as TodoCalendar from "./todoCalendar.ts";

export { TodoCalendar } from "./todoCalendar.ts";

const MOVE_LIMIT = 20;
const ACTIVITY_LIMIT = 200;

/** Old moves go first, so a busy todo keeps the comments written on it. */
const trimActivity = (activity: ReadonlyArray<TodoActivity>) => {
  let extraMoves = activity.filter((entry) => entry.comment === undefined).length - MOVE_LIMIT;
  return activity
    .filter((entry) => entry.comment !== undefined || extraMoves-- <= 0)
    .slice(-ACTIVITY_LIMIT);
};
/** Done and let-go todos stay in the list this long, so a mistake can be undone from the page. */
const CLOSED_RETENTION = Duration.days(30);

export class TodoStoreError extends Schema.TaggedError<TodoStoreError>()("TodoStoreError", {
  operation: Schema.Literals(["open", "list", "save"]),
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return `The todo list could not complete its ${this.operation} step.`;
  }
}

export class TodoNotFoundError extends Schema.TaggedError<TodoNotFoundError>()(
  "TodoNotFoundError",
  { todoId: TodoId },
) {
  override get message(): string {
    return `No todo has the id ${this.todoId}.`;
  }
}

export class TodoTitleRequiredError extends Schema.TaggedError<TodoTitleRequiredError>()(
  "TodoTitleRequiredError",
  {},
) {
  override get message(): string {
    return "A new todo needs a title.";
  }
}

const PARENT_PROBLEM = {
  missing: "is not in the list",
  nested: "is a subtask itself, and subtasks go one level deep",
  self: "is the todo being saved",
  hasSubtasks: "cannot be used, because the todo being saved has subtasks of its own",
} as const;

export class TodoParentError extends Schema.TaggedError<TodoParentError>()("TodoParentError", {
  parentId: TodoId,
  reason: Schema.Literals(["missing", "nested", "self", "hasSubtasks"]),
}) {
  override get message(): string {
    return `The parent ${this.parentId} ${PARENT_PROBLEM[this.reason]}.`;
  }
}

export type TodoSaveError =
  | TodoStoreError
  | TodoNotFoundError
  | TodoTitleRequiredError
  | TodoParentError;

const isClosed = (state: TodoState) => state === "done" || state === "letgo";

export class Todos extends Context.Service<
  Todos,
  {
    readonly list: () => Effect.Effect<ReadonlyArray<Todo>, TodoStoreError>;
    /** One todo and its subtasks, however long ago it was closed. */
    readonly get: (
      id: TodoId,
    ) => Effect.Effect<
      { readonly todo: Todo; readonly subtasks: ReadonlyArray<Todo> },
      TodoStoreError | TodoNotFoundError
    >;
    /** The whole list now, then again after every change. */
    readonly subscribe: () => Stream.Stream<TodoListResult, TodoStoreError>;
    readonly save: (input: TodoSaveInput, by: TodoActor) => Effect.Effect<Todo, TodoSaveError>;
  }
>()("t3/vex/todos") {}

const TodoRow = Schema.Struct({
  todo_id: Todo.fields.id,
  title: Todo.fields.title,
  state: Todo.fields.state,
  space: Todo.fields.space,
  notes: Todo.fields.notes,
  due: Todo.fields.due,
  planned_at: Schema.NullOr(Schema.String),
  waiting_on: Todo.fields.waitingOn,
  doing: Schema.Number,
  parent_id: Todo.fields.parentId,
  links_json: Schema.fromJsonString(Todo.fields.links),
  sort_rank: Todo.fields.rank,
  project_id: Todo.fields.projectId,
  added_by: Todo.fields.addedBy,
  activity_json: Schema.fromJsonString(Todo.fields.activity),
  created_at: Todo.fields.createdAt,
  updated_at: Todo.fields.updatedAt,
});
const decodeRows = Schema.decodeUnknownEffect(Schema.Array(TodoRow));
const decodeNextNumber = Schema.decodeUnknownEffect(
  Schema.Tuple([Schema.Struct({ next: Schema.Number })]),
);
const encodeRow = Schema.encodeEffect(TodoRow);

const rowToTodo = (row: typeof TodoRow.Type): Todo => ({
  id: row.todo_id,
  title: row.title,
  state: row.state,
  space: row.space,
  notes: row.notes,
  due: row.due,
  plannedAt: row.planned_at,
  waitingOn: row.waiting_on,
  doing: row.doing === 1,
  parentId: row.parent_id,
  links: row.links_json,
  rank: row.sort_rank,
  projectId: row.project_id,
  addedBy: row.added_by,
  activity: row.activity_json,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const iso = (value: DateTime.DateTime) => DateTime.formatIso(DateTime.toUtc(value));

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // Every change re-emits the full list; a slow subscriber needs only the newest signal.
  const changes = yield* PubSub.sliding<void>(1);

  // Created on first use, so a broken todo file fails todo calls and not server start.
  const ready = yield* Effect.cached(
    sql
      .withTransaction(
        Effect.gen(function* () {
          yield* sql`
            CREATE TABLE IF NOT EXISTS todos (
              todo_id TEXT PRIMARY KEY,
              title TEXT NOT NULL,
              state TEXT NOT NULL,
              space TEXT NOT NULL,
              notes TEXT NOT NULL,
              due TEXT,
              planned_at TEXT,
              waiting_on TEXT,
              doing INTEGER NOT NULL,
              parent_id TEXT,
              links_json TEXT NOT NULL,
              sort_rank REAL NOT NULL DEFAULT 0,
              project_id TEXT,
              added_by TEXT NOT NULL,
              activity_json TEXT NOT NULL,
              created_at TEXT NOT NULL,
              updated_at TEXT NOT NULL
            )
          `;
          // A file from an older build gains the newer columns in place, keeping every row.
          const columns = new Set(
            (yield* sql<{ readonly name: string }>`PRAGMA table_info(todos)`).map(
              (column) => column.name,
            ),
          );
          if (!columns.has("planned_at")) {
            yield* sql`ALTER TABLE todos ADD COLUMN planned_at TEXT`;
          }
          if (!columns.has("parent_id")) {
            yield* sql`ALTER TABLE todos ADD COLUMN parent_id TEXT`;
          }
          if (!columns.has("sort_rank")) {
            yield* sql`ALTER TABLE todos ADD COLUMN sort_rank REAL NOT NULL DEFAULT 0`;
            // Ids count up, so the order they were added becomes the starting order.
            yield* sql`UPDATE todos SET sort_rank = CAST(todo_id AS INTEGER)`;
          }
          if (!columns.has("project_id")) {
            yield* sql`ALTER TABLE todos ADD COLUMN project_id TEXT`;
          }
        }),
      )
      .pipe(Effect.mapError((cause) => new TodoStoreError({ operation: "open", cause }))),
  );

  const selectRows = (
    where: "listed" | { readonly todoId: TodoId } | { readonly parentId: TodoId },
    closedSince: string,
  ) =>
    (where === "listed"
      ? sql`
          SELECT * FROM todos
          WHERE state NOT IN ('done', 'letgo') OR updated_at >= ${closedSince}
            -- A finished subtask stays for as long as its parent is open, so the count holds.
            OR parent_id IN (SELECT todo_id FROM todos WHERE state NOT IN ('done', 'letgo'))
          -- The person's own order. Not updated_at: every edit rewrites it, and rows would
          -- move under the pointer.
          ORDER BY sort_rank ASC, CAST(todo_id AS INTEGER) ASC
        `
      : "todoId" in where
        ? sql`SELECT * FROM todos WHERE todo_id = ${where.todoId}`
        : sql`
            SELECT * FROM todos WHERE parent_id = ${where.parentId}
            ORDER BY sort_rank ASC, CAST(todo_id AS INTEGER) ASC
          `
    ).pipe(
      Effect.flatMap(decodeRows),
      Effect.map((rows) => rows.map(rowToTodo)),
    );

  const write = Effect.fn("Todos.write")(function* (todo: Todo) {
    const row = yield* encodeRow({
      todo_id: todo.id,
      title: todo.title,
      state: todo.state,
      space: todo.space,
      notes: todo.notes,
      due: todo.due,
      planned_at: todo.plannedAt ?? null,
      waiting_on: todo.waitingOn,
      doing: todo.doing ? 1 : 0,
      parent_id: todo.parentId,
      links_json: todo.links,
      sort_rank: todo.rank,
      project_id: todo.projectId,
      added_by: todo.addedBy,
      activity_json: todo.activity,
      created_at: todo.createdAt,
      updated_at: todo.updatedAt,
    });
    yield* sql`
      INSERT INTO todos (
        todo_id, title, state, space, notes, due, planned_at, waiting_on, doing,
        parent_id, links_json, sort_rank, project_id, added_by, activity_json, created_at,
        updated_at
      ) VALUES (
        ${row.todo_id}, ${row.title}, ${row.state}, ${row.space}, ${row.notes}, ${row.due}, ${row.planned_at},
        ${row.waiting_on}, ${row.doing}, ${row.parent_id}, ${row.links_json}, ${row.sort_rank},
        ${row.project_id}, ${row.added_by}, ${row.activity_json}, ${row.created_at}, ${row.updated_at}
      )
      ON CONFLICT (todo_id) DO UPDATE SET
        title = excluded.title,
        state = excluded.state,
        space = excluded.space,
        notes = excluded.notes,
        due = excluded.due,
        planned_at = excluded.planned_at,
        waiting_on = excluded.waiting_on,
        doing = excluded.doing,
        parent_id = excluded.parent_id,
        links_json = excluded.links_json,
        sort_rank = excluded.sort_rank,
        project_id = excluded.project_id,
        activity_json = excluded.activity_json,
        updated_at = excluded.updated_at
    `;
  });

  const list: Todos["Service"]["list"] = Effect.fn("Todos.list")(function* () {
    yield* ready;
    const closedSince = iso(DateTime.subtractDuration(yield* DateTime.now, CLOSED_RETENTION));
    return yield* selectRows("listed", closedSince).pipe(
      Effect.mapError((cause) => new TodoStoreError({ operation: "list", cause })),
    );
  });

  const get: Todos["Service"]["get"] = Effect.fn("Todos.get")(function* (id) {
    yield* ready;
    const now = iso(yield* DateTime.now);
    return yield* Effect.gen(function* () {
      const todo = (yield* selectRows({ todoId: id }, now))[0];
      if (todo === undefined) return yield* new TodoNotFoundError({ todoId: id });
      return { todo, subtasks: yield* selectRows({ parentId: id }, now) };
    }).pipe(
      Effect.catchTags({
        SqlError: (cause) => Effect.fail(new TodoStoreError({ operation: "list", cause })),
        SchemaError: (cause) => Effect.fail(new TodoStoreError({ operation: "list", cause })),
      }),
    );
  });

  // Ids are short counting numbers, so a person can say "14" and an agent can find it.
  const nextId = sql`
    SELECT COALESCE(MAX(CAST(todo_id AS INTEGER)), 0) + 1 AS next FROM todos
  `.pipe(
    Effect.flatMap(decodeNextNumber),
    Effect.map(([row]) => TodoId.make(String(row.next))),
  );
  const lastRank = sql`SELECT COALESCE(MAX(sort_rank), 0) + 1 AS next FROM todos`.pipe(
    Effect.flatMap(decodeNextNumber),
    Effect.map(([row]) => row.next),
  );

  const subscribe: Todos["Service"]["subscribe"] = () =>
    Stream.unwrap(
      Effect.gen(function* () {
        // Subscribe before reading to buffer concurrent changes.
        const subscription = yield* PubSub.subscribe(changes);
        const snapshot = list().pipe(Effect.map((todos) => ({ todos })));
        return Stream.concat(
          Stream.fromEffect(snapshot),
          Stream.fromSubscription(subscription).pipe(Stream.mapEffect(() => snapshot)),
        );
      }),
    );

  const save: Todos["Service"]["save"] = Effect.fn("Todos.save")(function* (input, by) {
    yield* ready;
    const now = iso(yield* DateTime.now);
    const todo = yield* sql
      .withTransaction(
        Effect.gen(function* () {
          const existing =
            input.id === undefined ? undefined : (yield* selectRows({ todoId: input.id }, now))[0];
          if (input.id !== undefined && existing === undefined) {
            return yield* new TodoNotFoundError({ todoId: input.id });
          }
          const title = input.title ?? existing?.title;
          if (title === undefined) return yield* new TodoTitleRequiredError();

          const parentId =
            input.parentId === undefined ? (existing?.parentId ?? null) : input.parentId;
          const parent =
            parentId === null ? undefined : (yield* selectRows({ todoId: parentId }, now))[0];
          if (parentId !== null && parentId !== existing?.parentId) {
            const reason =
              parent === undefined
                ? "missing"
                : parentId === existing?.id
                  ? "self"
                  : parent.parentId !== null
                    ? "nested"
                    : existing !== undefined &&
                        (yield* selectRows({ parentId: existing.id }, now)).length > 0
                      ? "hasSubtasks"
                      : null;
            if (reason !== null) return yield* new TodoParentError({ parentId, reason });
          }

          // Working on a todo puts it in Today, and leaving Today stops the work.
          // A new subtask starts beside its parent, so it shows inside the parent's card.
          const state =
            input.doing === true || input.plannedAt != null
              ? "today"
              : (input.state ??
                existing?.state ??
                (parent === undefined ? "inbox" : isClosed(parent.state) ? "next" : parent.state));
          const moved = existing !== undefined && existing.state !== state;
          const next: Todo = {
            id: existing?.id ?? (yield* nextId),
            title,
            state,
            // A subtask is always in its parent's space, so the space filter keeps them together.
            space: parent?.space ?? input.space ?? existing?.space ?? "personal",
            notes: input.notes ?? existing?.notes ?? "",
            due: input.due === undefined ? (existing?.due ?? null) : input.due,
            plannedAt:
              state !== "today" || parent?.state === "today"
                ? null
                : input.plannedAt === undefined
                  ? (existing?.plannedAt ?? null)
                  : input.plannedAt,
            waitingOn:
              input.waitingOn === undefined ? (existing?.waitingOn ?? null) : input.waitingOn,
            doing: state === "today" && (input.doing ?? existing?.doing ?? false),
            parentId,
            links: input.links ?? existing?.links ?? [],
            // Added or moved without a place given, it goes last, after everything already there.
            rank:
              input.rank ?? (existing !== undefined && !moved ? existing.rank : yield* lastRank),
            projectId:
              input.projectId === undefined ? (existing?.projectId ?? null) : input.projectId,
            addedBy: existing?.addedBy ?? by,
            activity: trimActivity([
              ...(existing?.activity ?? [{ at: now, by }]),
              ...(moved || input.comment !== undefined
                ? [
                    {
                      at: now,
                      by,
                      ...(moved ? { to: state } : {}),
                      ...(input.comment === undefined ? {} : { comment: input.comment }),
                    },
                  ]
                : []),
            ]),
            createdAt: existing?.createdAt ?? now,
            updatedAt: now,
          };

          // Only one todo is being worked on at a time.
          if (next.doing) {
            yield* sql`UPDATE todos SET doing = 0 WHERE doing = 1 AND todo_id != ${next.id}`;
          }
          yield* write(next);

          // Subtasks sitting with their parent move with it, and closing a parent closes the
          // rest. Reopening it leaves them alone, so finished subtasks stay finished.
          if (existing !== undefined && (moved || existing.space !== next.space)) {
            for (const child of yield* selectRows({ parentId: next.id }, now)) {
              const follows =
                moved &&
                !isClosed(child.state) &&
                (isClosed(state) || (child.state === existing.state && !isClosed(existing.state)));
              const joined =
                state === "today" && child.state === "today" && child.plannedAt != null;
              if (!follows && !joined && child.space === next.space) continue;
              yield* write({
                ...child,
                space: next.space,
                state: follows ? state : child.state,
                plannedAt: follows || joined ? null : (child.plannedAt ?? null),
                doing: child.doing && (follows ? state : child.state) === "today",
                activity: follows
                  ? trimActivity([...child.activity, { at: now, by, to: state }])
                  : child.activity,
                updatedAt: now,
              });
            }
          }
          return next;
        }),
      )
      .pipe(
        Effect.catchTags({
          SqlError: (cause) => Effect.fail(new TodoStoreError({ operation: "save", cause })),
          SchemaError: (cause) => Effect.fail(new TodoStoreError({ operation: "save", cause })),
        }),
      );
    yield* PubSub.publish(changes, undefined);
    return todo;
  });

  return Todos.of({ list, get, subscribe, save });
});

/** Its own file: upstream's migration numbers and the main database's readers stay untouched. */
const layerDatabase = Layer.unwrap(
  Effect.gen(function* () {
    const { stateDir } = yield* ServerConfig.ServerConfig;
    const path = yield* Path.Path;
    return NodeSqliteClient.layer({ filename: path.join(stateDir, "todos.sqlite") });
  }),
);

/** The calendar keeps which calendars are shown in the same file. */
export const layer = Layer.mergeAll(Layer.effect(Todos, make), TodoCalendar.layer).pipe(
  Layer.provide(layerDatabase),
);

/** The WebSocket handlers for the todo RPCs. The service's messages are safe to send. */
export const rpcHandlers = (
  todos: Todos["Service"],
  calendar: TodoCalendar.TodoCalendar["Service"],
) => ({
  ...TodoCalendar.rpcHandlers(calendar),
  [WS_METHODS.todosSubscribe]: (_input: TodoListInput) =>
    todos
      .subscribe()
      .pipe(Stream.mapError((error) => new TodoRequestError({ message: error.message }))),
  [WS_METHODS.todosSave]: (input: TodoSaveInput) =>
    todos
      .save(input, "user")
      .pipe(Effect.mapError((error) => new TodoRequestError({ message: error.message }))),
});
