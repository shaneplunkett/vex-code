import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import * as TodoCalendar from "./todoCalendar.ts";

const SECRET = "client-secret-value";

/** Google's token, revoke and Calendar endpoints, answering from what the test sets. */
const fakeGoogle = () => {
  const google = {
    tokenForms: [] as Array<URLSearchParams>,
    revoked: [] as Array<string>,
    apiCalls: [] as Array<URL>,
    /** The access tokens Google treats as expired. */
    refused: new Set<string>(),
    unavailable: new Set<string>(),
    refresh: { status: 200, body: { access_token: "access-2", expires_in: 3600 } } as {
      status: number;
      body: unknown;
    },
    events: {} as Record<string, ReadonlyArray<unknown>>,
  };
  const client = HttpClient.make((request, url) =>
    Effect.sync(() => {
      const json = (status: number, body: unknown) =>
        HttpClientResponse.fromWeb(
          request,
          new Response(JSON.stringify(body), {
            status,
            headers: { "content-type": "application/json" },
          }),
        );
      const form = new URLSearchParams(
        request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : "",
      );
      if (url.href === "https://oauth2.googleapis.com/token") {
        google.tokenForms.push(form);
        if (form.get("client_secret") !== SECRET) {
          return json(401, { error: "invalid_client", error_description: `bad ${SECRET}` });
        }
        return form.get("grant_type") === "refresh_token"
          ? json(google.refresh.status, google.refresh.body)
          : json(200, { access_token: "access-1", refresh_token: "refresh-1", expires_in: 3600 });
      }
      if (url.href === "https://oauth2.googleapis.com/revoke") {
        google.revoked.push(form.get("token") ?? "");
        return json(200, {});
      }
      google.apiCalls.push(url);
      const token = (request.headers.authorization ?? "").replace("Bearer ", "");
      if (google.refused.has(token)) return json(401, { error: { code: 401 } });
      if (url.pathname === "/calendar/v3/users/me/calendarList") {
        return json(200, {
          items: [
            { id: "team@group", summary: "Team", selected: true },
            { id: "me@example.com", summary: "Me", primary: true, selected: true },
            { id: "holidays@group", summary: "Holidays", selected: false },
          ],
        });
      }
      const calendarId = decodeURIComponent(url.pathname.split("/")[4] ?? "");
      if (google.unavailable.has(calendarId)) return json(503, {});
      return json(200, { items: google.events[calendarId] ?? [] });
    }),
  );
  return { google, layer: Layer.succeed(HttpClient.HttpClient, client) };
};

const layerFor = (http: Layer.Layer<HttpClient.HttpClient>) =>
  TodoCalendar.layerWithoutHttp.pipe(
    Layer.provide(http),
    Layer.provide(NodeSqliteClient.layer({ filename: ":memory:" })),
    Layer.provideMerge(ServerSecretStore.layer),
    Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "t3-todo-calendar-" })),
    Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
  );

const approve = (authorizationUrl: string) => {
  const approved = new URL(authorizationUrl);
  const callback = new URL(approved.searchParams.get("redirect_uri") ?? "");
  callback.searchParams.set("code", "the-code");
  callback.searchParams.set("state", approved.searchParams.get("state") ?? "");
  return callback.toString();
};

const DAY = { timeMin: "2026-12-13T00:00:00+11:00", timeMax: "2026-12-14T00:00:00+11:00" };

it.effect("connects read-only and shows the day's events the agenda needs", () => {
  const { google, layer } = fakeGoogle();
  return Effect.gen(function* () {
    const calendar = yield* TodoCalendar.TodoCalendar;
    assert.include((yield* Effect.flip(calendar.connect({}))).message, "client ID and secret");

    const { authorizationUrl } = yield* calendar.connect({
      clientId: "client-id",
      clientSecret: SECRET,
    });
    const approved = new URL(authorizationUrl);
    assert.strictEqual(
      approved.searchParams.get("scope"),
      "https://www.googleapis.com/auth/calendar.readonly",
    );
    assert.strictEqual(approved.searchParams.get("access_type"), "offline");
    assert.strictEqual(approved.searchParams.get("prompt"), "consent");
    assert.strictEqual(approved.searchParams.get("code_challenge_method"), "S256");
    assert.notInclude(authorizationUrl, SECRET);

    // An address from another sign-in is refused, and nothing is saved until Google accepts.
    const callback = approve(authorizationUrl);
    const forged = new URL(callback);
    forged.searchParams.set("state", "someone-else");
    assert.include(
      (yield* Effect.flip(calendar.complete(forged.toString()))).message,
      "isn't from this sign-in",
    );
    assert.isFalse((yield* calendar.status()).hasClient);
    yield* calendar.complete(callback);
    assert.strictEqual(google.tokenForms[0]?.get("code_verifier")?.length, 43);

    const status = yield* calendar.status();
    assert.deepStrictEqual(status, {
      connected: true,
      hasClient: true,
      calendars: [
        { id: "me@example.com", name: "Me", primary: true, shown: true },
        { id: "team@group", name: "Team", primary: false, shown: true },
        { id: "holidays@group", name: "Holidays", primary: false, shown: false },
      ],
    });

    const at = (time: string) => ({ dateTime: `2026-12-13T${time}:00+11:00` });
    google.events = {
      "me@example.com": [
        {
          id: "standup",
          summary: "Standup",
          start: at("09:00"),
          end: at("09:15"),
          attendees: [{ self: true, responseStatus: "accepted" }],
          attendeesOmitted: true,
          htmlLink: "https://calendar.google.com/event?eid=1",
        },
        {
          id: "solo",
          summary: "Focus",
          start: at("10:00"),
          end: at("11:00"),
          transparency: "transparent",
        },
        {
          id: "skip",
          summary: "Skipped",
          start: at("12:00"),
          end: at("13:00"),
          attendees: [{ self: true, responseStatus: "declined" }, { email: "x@example.com" }],
        },
        { id: "gone", status: "cancelled" },
        { id: "office", eventType: "workingLocation", start: at("08:00"), end: at("17:00") },
        {
          id: "leave",
          summary: "Leave",
          start: { date: "2026-12-13" },
          end: { date: "2026-12-14" },
        },
      ],
      // The same meeting on a shared calendar keeps the owner's own copy.
      "team@group": [
        {
          id: "standup",
          summary: "Standup",
          start: at("09:00"),
          end: at("09:15"),
          attendees: [{ self: true, responseStatus: "needsAction" }],
        },
      ],
    };
    google.unavailable.add("team@group");
    const partial = yield* calendar.events(DAY);
    assert.isTrue(partial.incomplete);
    assert.isTrue(partial.events.some((event) => event.id === "standup"));
    google.unavailable.clear();
    google.apiCalls.length = 0;
    const { events, incomplete } = yield* calendar.events(DAY);
    assert.isFalse(incomplete);
    assert.deepStrictEqual(
      events.map((event) => [
        event.id,
        event.calendarId,
        event.allDay,
        event.response,
        event.transparency,
        event.hasOthers,
      ]),
      [
        ["leave", "me@example.com", true, null, "busy", false],
        ["standup", "me@example.com", false, "accepted", "busy", true],
        ["solo", "me@example.com", false, null, "free", false],
      ],
    );
    const eventCalls = google.apiCalls.filter((url) => url.pathname.endsWith("/events"));
    assert.deepStrictEqual(
      eventCalls.map((url) => decodeURIComponent(url.pathname.split("/")[4] ?? "")).toSorted(),
      ["me@example.com", "team@group"],
    );
    assert.strictEqual(eventCalls[0]?.searchParams.get("maxAttendees"), "1");
    assert.strictEqual(eventCalls[0]?.searchParams.get("timeMin"), "2026-12-12T13:00:00.000Z");

    // A second look within the cache asks Google nothing; showing a calendar asks again.
    const calls = google.apiCalls.length;
    yield* calendar.events(DAY);
    assert.strictEqual(google.apiCalls.length, calls);
    yield* calendar.show("holidays@group", true);
    yield* calendar.events(DAY);
    assert.isTrue(
      google.apiCalls.some((url) => url.pathname.includes(encodeURIComponent("holidays@group"))),
    );
  }).pipe(Effect.provide(layerFor(layer)));
});

it.effect("refreshes a refused token, forgets a revoked grant, and never shows a secret", () => {
  const { google, layer } = fakeGoogle();
  return Effect.gen(function* () {
    const calendar = yield* TodoCalendar.TodoCalendar;
    const messages: Array<string> = [];
    const flip = <A>(effect: Effect.Effect<A, TodoCalendar.TodoCalendarError>) =>
      Effect.flip(effect).pipe(
        Effect.tap((error) => Effect.sync(() => messages.push(error.message))),
      );

    // A wrong secret is refused without echoing what Google said back.
    const wrong = yield* calendar.connect({ clientId: "client-id", clientSecret: "wrong" });
    assert.include(
      (yield* flip(calendar.complete(approve(wrong.authorizationUrl)))).message,
      "client ID and secret",
    );

    // A sign-in left open too long must start again.
    const stale = yield* calendar.connect({ clientId: "client-id", clientSecret: SECRET });
    yield* TestClock.adjust("11 minutes");
    assert.include(
      (yield* flip(calendar.complete(approve(stale.authorizationUrl)))).message,
      "again",
    );

    const fresh = yield* calendar.connect({ clientId: "client-id", clientSecret: SECRET });
    yield* calendar.complete(approve(fresh.authorizationUrl));

    // Google refuses the token it issued: one refresh, then the call goes through.
    google.refused.add("access-1");
    assert.isTrue((yield* calendar.status()).connected);
    assert.deepStrictEqual(
      google.tokenForms.map((form) => form.get("grant_type")),
      ["authorization_code", "authorization_code", "refresh_token"],
    );

    // Revoked at Google: the grant is forgotten, the client stays for the next connect.
    google.refused.add("access-2");
    google.refresh = {
      status: 400,
      body: { error: "invalid_grant", error_description: `refresh-1 ${SECRET}` },
    };
    yield* calendar.show("me@example.com", false);
    yield* flip(calendar.events(DAY));
    assert.deepStrictEqual(yield* calendar.status(), {
      connected: false,
      hasClient: true,
      calendars: [],
    });
    assert.deepStrictEqual(yield* calendar.events(DAY), {
      connected: false,
      incomplete: true,
      events: [],
    });

    const again = yield* calendar.connect({});
    yield* calendar.complete(approve(again.authorizationUrl));
    yield* calendar.disconnect();
    assert.deepStrictEqual(google.revoked, []);
    assert.isFalse((yield* calendar.status()).connected);

    for (const message of messages) {
      for (const secret of [SECRET, "refresh-1", "access-1", "access-2", "the-code"]) {
        assert.notInclude(message, secret);
      }
    }
  }).pipe(Effect.provide(layerFor(layer)));
});
