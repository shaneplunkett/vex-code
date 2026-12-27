import { TodoId } from "@t3tools/contracts/todo";
import { expect } from "e2e";
import * as Effect from "effect/Effect";

import { T3_HOME } from "../e2e.config.ts";
import { rpcClient, runPromise, test, WEB } from "./t3.ts";

test(
  "The Todos page shows a subtask saved from elsewhere without a reload",
  WEB,
  async ({ t3, app, screen }) => {
    await t3.project("demo");
    await t3.open("/todos?view=inbox");

    await screen.getByRole("textbox", "Add to Inbox").fill("Repot the monstera");
    await screen.getByRole("button", "Add to Inbox").tap();
    await screen.getByRole("button", "Today").tap();
    await screen.getByRole("button", "Board").tap();
    await expect(screen.getByRole("checkbox", "Done: Repot the monstera")).toBeVisible();

    // An agent's `todo_save` reaches the same store by another road; a second client stands in.
    await runPromise(
      Effect.gen(function* () {
        const client = yield* rpcClient(T3_HOME, app.baseUrl ?? "");
        yield* client["todos.save"]({
          title: "Get the potting mix",
          parentId: TodoId.make("1"),
        });
      }).pipe(Effect.scoped),
    );

    const subtask = screen.getByRole("checkbox", "Get the potting mix");
    await expect(subtask).toBeVisible();
    await subtask.tap();
    await expect(screen.getByText("1/1")).toBeVisible();
    await app.screenshot("subtask-on-today-card");
  },
);
