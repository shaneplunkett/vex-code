import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import { TodoId } from "@t3tools/contracts/todo";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as SqlClient from "effect/sql/SqlClient";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import * as Todos from "./todos.ts";

it.effect("a todo file from the first build opens with its rows and gains the newer fields", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const baseDir = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-todos-" });
    const config = ServerConfig.layerTest(baseDir, baseDir);
    const { stateDir } = yield* Effect.provide(ServerConfig.ServerConfig, config);

    yield* Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`
        CREATE TABLE todos (
          todo_id TEXT PRIMARY KEY, title TEXT NOT NULL, state TEXT NOT NULL,
          space TEXT NOT NULL, notes TEXT NOT NULL, due TEXT, waiting_on TEXT,
          doing INTEGER NOT NULL, links_json TEXT NOT NULL, added_by TEXT NOT NULL,
          activity_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
        )
      `;
      const at = "2026-01-01T00:00:00.000Z";
      yield* sql`
        INSERT INTO todos VALUES
          ('2', 'Renew the lease', 'next', 'personal', '', NULL, NULL, 0, '[]', 'user', '[]', ${at}, ${at})
      `;
    }).pipe(
      Effect.provide(NodeSqliteClient.layer({ filename: path.join(stateDir, "todos.sqlite") })),
    );

    yield* Effect.gen(function* () {
      const todos = yield* Todos.Todos;
      const [old] = yield* todos.list();
      assert.deepStrictEqual(
        { title: old?.title, parentId: old?.parentId, rank: old?.rank, projectId: old?.projectId },
        { title: "Renew the lease", parentId: null, rank: 2, projectId: null },
      );

      const id = TodoId.make("2");
      const projectId = ProjectId.make("project-1");
      yield* todos.save({ id, projectId }, "user");
      const kept = yield* todos.save({ id, notes: "Call first" }, "user");
      assert.strictEqual(kept.projectId, projectId);
      const cleared = yield* todos.save({ id, projectId: null }, "user");
      assert.strictEqual(cleared.projectId, null);

      assert.strictEqual(old?.plannedAt, null);
      const plannedAt = "2026-01-02T09:15:00+11:00";
      const placed = yield* todos.save({ id, plannedAt }, "agent");
      assert.strictEqual(placed.state, "today");
      yield* todos.save({ id, title: placed.title }, "user");
      assert.strictEqual((yield* todos.get(id)).todo.plannedAt, plannedAt);
      assert.strictEqual((yield* todos.save({ id, plannedAt: null }, "user")).state, "today");
      assert.strictEqual((yield* todos.get(id)).todo.plannedAt, null);
      yield* todos.save({ id, plannedAt }, "user");
      assert.strictEqual((yield* todos.save({ id, state: "done" }, "user")).plannedAt, null);

      // The calendar's choices go in the same file without touching its todos.
      const calendar = yield* Todos.TodoCalendar;
      yield* calendar.show("team@group.calendar.google.com", false);
      assert.deepStrictEqual(
        (yield* todos.list()).map((todo) => todo.title),
        ["Renew the lease"],
      );
    }).pipe(
      Effect.provide(
        Todos.layer.pipe(Layer.provide(ServerSecretStore.layer), Layer.provide(config)),
      ),
    );
  }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)), Effect.scoped),
);
