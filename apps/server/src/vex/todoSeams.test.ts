import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { describe, expect, it } from "@effect/vitest";

/**
 * Upstream merges guard. Todos reach the server, the agent tools and the web
 * app through one-line seams in upstream files, and resolving a conflict toward
 * upstream drops one without breaking the build. When this fails, reattach the
 * named seam rather than deleting the entry.
 */
const SEAMS: ReadonlyArray<{
  readonly file: string;
  readonly expects: ReadonlyArray<string>;
  /** Seams that sit in two places in the file, where losing either one is a loss. */
  readonly twice?: ReadonlyArray<string>;
  readonly why: string;
}> = [
  {
    file: "packages/contracts/package.json",
    expects: ['"./todo": "./src/todo.ts"'],
    why: "todo wire shapes are exported",
  },
  {
    file: "packages/contracts/src/rpc.ts",
    expects: [
      "WsTodosSubscribeRpc,",
      "WsTodosSaveRpc,",
      "WsTodosCalendarStatusRpc,",
      "WsTodosCalendarConnectRpc,",
      "WsTodosCalendarCompleteRpc,",
      "WsTodosCalendarDisconnectRpc,",
      "WsTodosCalendarShowRpc,",
      "WsTodosCalendarEventsRpc,",
    ],
    why: "the todo and calendar RPCs are in the WebSocket group",
  },
  {
    file: "packages/contracts/src/clientRpcPermissions.ts",
    expects: [
      "[WS_METHODS.todosSave]",
      "[WS_METHODS.todosCalendarConnect]",
      "[WS_METHODS.todosCalendarComplete]",
      "[WS_METHODS.todosCalendarDisconnect]",
      "[WS_METHODS.todosCalendarShow]",
    ],
    why: "the page disables editing and calendar connecting for read-only sessions",
  },
  {
    file: "apps/server/src/auth/RpcAuthorization.ts",
    expects: ["[WS_METHODS.todosCalendarStatus]", "[WS_METHODS.todosCalendarEvents]"],
    why: "reading the calendar needs the same scope as reading the todos",
  },
  {
    file: "packages/client-runtime/src/rpc/client.ts",
    expects: ["typeof WS_METHODS.todosSubscribe"],
    why: "the live list is a subscription",
  },
  {
    file: "apps/server/src/server.ts",
    expects: ["Todos.layer"],
    why: "the store is part of the server",
  },
  {
    file: "apps/server/src/ws.ts",
    expects: ["yield* TodoCalendar.TodoCalendar;", "Todos.rpcHandlers(todos, todoCalendar)"],
    why: "the todo and calendar RPCs",
  },
  {
    file: "apps/server/src/mcp/McpHttpServer.ts",
    expects: ["TodoTools.TodoToolkit", "layerTodoToolkit,"],
    why: "agents get todo_list and todo_save",
  },
  {
    file: "evals/mcp-tool-use/run.ts",
    expects: ["TodoToolkit,"],
    why: "the tool-use eval replays the todo tools, so cases/todos.ndjson can run",
  },
  {
    file: "apps/web/src/components/sidebar/SidebarChrome.tsx",
    expects: ["handleTodosClick"],
    why: "sidebar entry",
  },
  {
    file: "apps/web/src/components/sidebar/mainAppLocation.ts",
    expects: ["issues|workflows|todos|wrapped)"],
    why: "the sidebar treats Todos as a utility page",
  },
  {
    file: "apps/web/src/components/CommandPalette.tsx",
    expects: ['"action:todos"', '"action:todos-beside-thread"'],
    why: "command palette entries for the page and the thread tab",
  },
  {
    file: "apps/web/src/rightPanelStore.ts",
    expects: ['  "todos",', '{ id: "todos"; kind: "todos" }', 'return { id: "todos", kind };'],
    why: "Todos is a tab kind a thread's right panel can open and restore",
  },
  {
    file: "apps/web/src/closedViewStore.ts",
    expects: ['case "todos":'],
    why: "a closed Todos tab can be reopened",
  },
  {
    file: "apps/web/src/components/RightPanelTabs.tsx",
    expects: ["return resolve(TODOS_TAB_TITLE);", "<TodosTabIcon", "onAddTodos={props.onAddTodos}"],
    twice: ["...todosAddActions(props.onAddTodos),"],
    why: "the tab has a title and icon, and both add menus offer it",
  },
  {
    file: "apps/web/src/components/chat/RightPanelSurfaceContent.tsx",
    expects: ["<TodosPanel environmentId={threadRef.environmentId} />"],
    why: "the tab shows the list",
  },
  {
    file: "apps/web/src/components/ChatView.tsx",
    expects: ["onAddTodos={"],
    why: "a thread offers the Todos tab",
  },
];

const repoRoot = NodePath.resolve(import.meta.dirname, "../../../..");

describe("todo seams", () => {
  it.each(SEAMS)("$file: $why", (seam) => {
    const source = NodeFS.readFileSync(NodePath.join(repoRoot, seam.file), "utf8");
    for (const expected of seam.expects) {
      expect(source, `${seam.file} lost its todos seam`).toContain(expected);
    }
    for (const expected of seam.twice ?? []) {
      expect(source.split(expected), `${seam.file} lost a todos seam`).toHaveLength(3);
    }
  });
});
