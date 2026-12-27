// Read-only Google Calendar for the Todos page. The scope is fixed to calendar.readonly, so
// nothing here can write to Google. The client and grant live in the server secret store and
// never reach a client, a log or an error message.
import { WS_METHODS } from "@t3tools/contracts/rpc";
import {
  TodoCalendarRequestError,
  type TodoCalendarCompleteInput,
  type TodoCalendarConnectInput,
  type TodoCalendarDisconnectInput,
  type TodoCalendarEvent,
  type TodoCalendarEventsInput,
  type TodoCalendarEventsResult,
  type TodoCalendarShowInput,
  type TodoCalendarStatus,
  type TodoCalendarStatusInput,
  type TodoCalendarSummary,
} from "@t3tools/contracts/todo";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Digest from "effect/crypto/Digest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Base64Url from "effect/encoding/Base64Url";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";

const AUTHORIZATION_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const API_BASE = "https://www.googleapis.com/calendar/v3";
const SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
const SECRET_NAME = "todo-calendar-google";

const PENDING_TTL_MS = 10 * 60_000;
const REFRESH_MARGIN_MS = 5 * 60_000;
const CACHE_TTL_MS = 2 * 60_000;
const MAX_WINDOW_MS = 8 * 24 * 60 * 60_000;
const TOKEN_RESPONSE_BYTES = 64 * 1024;
const API_RESPONSE_BYTES = 1024 * 1024;
const MAX_PAGES = 4;
const REQUEST_TIMEOUT = "15 seconds";
/** RFC 6749 token error codes; anything else Google sends is not shown. */
const OAUTH_ERROR_CODES: ReadonlySet<string> = new Set([
  "invalid_request",
  "invalid_client",
  "invalid_grant",
  "unauthorized_client",
  "unsupported_grant_type",
  "invalid_scope",
  "access_denied",
  "server_error",
  "temporarily_unavailable",
]);
const EVENT_FIELDS =
  "items(id,status,eventType,summary,start,end,transparency,htmlLink,attendeesOmitted,attendees(self,resource,responseStatus)),nextPageToken";
const CALENDAR_FIELDS = "items(id,summary,summaryOverride,primary,selected),nextPageToken";

/** Safe to show: carries no address with a code, no token and no secret. */
export class TodoCalendarError extends Schema.TaggedError<TodoCalendarError>()(
  "TodoCalendarError",
  {
    detail: Schema.String,
    /** Google refused the grant itself; it is forgotten rather than retried. */
    rejected: Schema.optional(Schema.Boolean),
  },
) {
  override get message(): string {
    return this.detail;
  }
}

const Stored = Schema.fromJsonString(
  Schema.Struct({
    clientId: Schema.String,
    clientSecret: Schema.String,
    accessToken: Schema.optional(Schema.String),
    refreshToken: Schema.optional(Schema.String),
    /** Epoch milliseconds. */
    expiresAt: Schema.optional(Schema.Number),
  }),
);
type Stored = typeof Stored.Type;
const decodeStored = Schema.decodeUnknownOption(Stored);
const encodeStored = Schema.encodeEffect(Stored);
const decodeJsonObject = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)),
);

const GoogleTime = Schema.Struct({
  date: Schema.optional(Schema.String),
  dateTime: Schema.optional(Schema.String),
});
const GoogleEvent = Schema.Struct({
  id: Schema.String,
  status: Schema.optional(Schema.String),
  eventType: Schema.optional(Schema.String),
  summary: Schema.optional(Schema.String),
  start: Schema.optional(GoogleTime),
  end: Schema.optional(GoogleTime),
  transparency: Schema.optional(Schema.String),
  htmlLink: Schema.optional(Schema.String),
  attendeesOmitted: Schema.optional(Schema.Boolean),
  attendees: Schema.optional(
    Schema.Array(
      Schema.Struct({
        self: Schema.optional(Schema.Boolean),
        resource: Schema.optional(Schema.Boolean),
        responseStatus: Schema.optional(Schema.String),
      }),
    ),
  ),
});
const decodeEventPage = Schema.decodeUnknownOption(
  Schema.Struct({
    items: Schema.optional(Schema.Array(Schema.Unknown)),
    nextPageToken: Schema.optional(Schema.String),
  }),
);
const decodeEvent = Schema.decodeUnknownOption(GoogleEvent);
const decodeCalendarPage = Schema.decodeUnknownOption(
  Schema.Struct({
    items: Schema.optional(
      Schema.Array(
        Schema.Struct({
          id: Schema.String,
          summary: Schema.optional(Schema.String),
          summaryOverride: Schema.optional(Schema.String),
          primary: Schema.optional(Schema.Boolean),
          selected: Schema.optional(Schema.Boolean),
        }),
      ),
    ),
    nextPageToken: Schema.optional(Schema.String),
  }),
);
const decodeShownRows = Schema.decodeUnknownEffect(
  Schema.Array(Schema.Struct({ calendar_id: Schema.String, shown: Schema.Number })),
);

const RESPONSES = new Set(["needsAction", "declined", "tentative", "accepted"]);
const isResponse = (
  value: string | undefined,
): value is NonNullable<TodoCalendarEvent["response"]> =>
  value !== undefined && RESPONSES.has(value);

/** Null for an event a day's agenda leaves out: cancelled, a working location, or no times. */
const toCalendarEvent = (
  calendarId: string,
  google: typeof GoogleEvent.Type,
): TodoCalendarEvent | null => {
  if (google.status === "cancelled" || google.eventType === "workingLocation") return null;
  const allDay = google.start?.date !== undefined;
  const start = allDay ? google.start?.date : google.start?.dateTime;
  const end = allDay ? google.end?.date : google.end?.dateTime;
  if (start === undefined || end === undefined || google.id.trim() === "") return null;
  const attendees = google.attendees ?? [];
  const own = attendees.find((attendee) => attendee.self === true)?.responseStatus;
  return {
    id: google.id,
    calendarId,
    title: google.summary ?? "",
    start,
    end,
    allDay,
    response: isResponse(own) ? own : null,
    transparency: google.transparency === "transparent" ? "free" : "busy",
    // With maxAttendees=1 Google returns only the calendar's own entry and marks the rest omitted.
    hasOthers:
      google.attendeesOmitted === true ||
      attendees.some((attendee) => attendee.self !== true && attendee.resource !== true),
    htmlLink: google.htmlLink ?? null,
  };
};

interface GoogleCalendar {
  readonly id: string;
  readonly name: string;
  readonly primary: boolean;
  /** Shown in Google Calendar's own list. */
  readonly selected: boolean;
}

interface PendingSignIn {
  readonly startedAt: number;
  readonly state: string;
  readonly verifier: string;
  readonly redirectUri: string;
  /** A client typed into this sign-in; it is saved only once Google accepts it. */
  readonly client: { readonly clientId: string; readonly clientSecret: string } | undefined;
}

const stringOf = (value: unknown) => (typeof value === "string" ? value : undefined);

const readCapped = <E>(body: Stream.Stream<Uint8Array, E>, cap: number) =>
  Effect.suspend(() => {
    const chunks: Array<Uint8Array> = [];
    let size = 0;
    let over = false;
    return body.pipe(
      Stream.takeWhile((chunk) => {
        size += chunk.byteLength;
        over = size > cap;
        if (!over) chunks.push(chunk);
        return !over;
      }),
      Stream.runDrain,
      Effect.map(() => {
        if (over) return undefined;
        const bytes = new Uint8Array(size);
        let offset = 0;
        for (const chunk of chunks) {
          bytes.set(chunk, offset);
          offset += chunk.byteLength;
        }
        return new TextDecoder().decode(bytes);
      }),
    );
  });

function parsePasted(text: string): URL | undefined {
  for (const candidate of [text.trim(), `http://${text.trim()}`]) {
    if (URL.canParse(candidate)) return new URL(candidate);
  }
  return undefined;
}

const fail = (detail: string) => new TodoCalendarError({ detail });
const notConnected = () => fail("Google Calendar isn't connected.");
const unreachable = () => fail("Couldn't reach Google Calendar.");
const startAgain = () => fail("Start connecting Google Calendar again.");

export class TodoCalendar extends Context.Service<
  TodoCalendar,
  {
    readonly status: () => Effect.Effect<TodoCalendarStatus, TodoCalendarError>;
    /** The page to approve on. Its redirect is a loopback address the user pastes back. */
    readonly connect: (
      input: TodoCalendarConnectInput,
    ) => Effect.Effect<{ readonly authorizationUrl: string }, TodoCalendarError>;
    readonly complete: (callbackUrl: string) => Effect.Effect<void, TodoCalendarError>;
    /** Forget only this grant. Google revocation would also sign out other clients of the same project. */
    readonly disconnect: () => Effect.Effect<void, TodoCalendarError>;
    readonly show: (calendarId: string, shown: boolean) => Effect.Effect<void, TodoCalendarError>;
    /** Events of the shown calendars overlapping the window; none when not connected. */
    readonly events: (
      window: TodoCalendarEventsInput,
    ) => Effect.Effect<TodoCalendarEventsResult, TodoCalendarError>;
  }
>()("t3/vex/todoCalendar") {}

const make = Effect.gen(function* () {
  const store = yield* ServerSecretStore.ServerSecretStore;
  const http = yield* HttpClient.HttpClient;
  const digest = yield* Digest.Digest;
  const random = yield* SecureRandom.SecureRandom;
  const sql = yield* SqlClient.SqlClient;
  const lock = yield* Semaphore.make(1);
  let pending: PendingSignIn | undefined;
  /** Counts disconnects, so a sign-in that began before one never saves its grant. */
  let disconnects = 0;
  const eventCache = new Map<
    string,
    {
      readonly at: number;
      readonly result: Effect.Effect<TodoCalendarEventsResult, TodoCalendarError>;
    }
  >();
  let calendarCache:
    | {
        readonly at: number;
        readonly result: Effect.Effect<ReadonlyArray<GoogleCalendar>, TodoCalendarError>;
      }
    | undefined;
  const clearCaches = Effect.sync(() => {
    eventCache.clear();
    calendarCache = undefined;
  });

  const ready = yield* Effect.cached(
    sql`
      CREATE TABLE IF NOT EXISTS todo_calendars (
        calendar_id TEXT PRIMARY KEY,
        shown INTEGER NOT NULL
      )
    `.pipe(Effect.mapError(() => fail("Couldn't open the calendar settings."))),
  );

  const randomText = (bytes: number) =>
    random.randomBytes(bytes).pipe(Effect.map(Base64Url.encode));

  /** Status and a JSON object body; redirects are never followed, so a token can't leave. */
  const send = (request: HttpClientRequest.HttpClientRequest, cap: number) =>
    http.execute(HttpClientRequest.acceptJson(request)).pipe(
      Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
      Effect.provideService(HttpClient.TracerPropagationEnabled, false),
      // Span attributes would record URLs that carry calendar ids and page tokens.
      Effect.provideService(HttpClient.TracerDisabledWhen, () => true),
      Effect.flatMap((response) =>
        readCapped(response.stream, cap).pipe(
          Effect.map((text) => ({
            status: response.status,
            body: text === undefined ? undefined : Option.getOrUndefined(decodeJsonObject(text)),
          })),
        ),
      ),
      Effect.timeout(REQUEST_TIMEOUT),
      Effect.mapError(unreachable),
    );

  const readStored = store.get(SECRET_NAME).pipe(
    Effect.orElseSucceed(() => Option.none<Uint8Array>()),
    Effect.map((value) =>
      Option.getOrUndefined(
        Option.flatMap(value, (bytes) => decodeStored(new TextDecoder().decode(bytes))),
      ),
    ),
  );
  const writeStored = (entry: Stored) =>
    encodeStored(entry).pipe(
      Effect.flatMap((text) => store.set(SECRET_NAME, new TextEncoder().encode(text))),
    );
  const withoutGrant = (entry: Stored): Stored => ({
    clientId: entry.clientId,
    clientSecret: entry.clientSecret,
  });
  const hasGrant = (entry: Stored | undefined, now: number) =>
    entry?.refreshToken !== undefined ||
    (entry?.accessToken !== undefined && (entry.expiresAt === undefined || entry.expiresAt > now));

  const tokenRequest = Effect.fn("TodoCalendar.tokenRequest")(function* (
    form: Record<string, string>,
    client: { readonly clientId: string; readonly clientSecret: string },
  ) {
    const response = yield* send(
      HttpClientRequest.bodyUrlParams(HttpClientRequest.post(TOKEN_ENDPOINT), {
        ...form,
        client_id: client.clientId,
        client_secret: client.clientSecret,
      }),
      TOKEN_RESPONSE_BYTES,
    );
    const accessToken = stringOf(response.body?.access_token);
    if (response.status === 200 && accessToken !== undefined) {
      const expiresIn = response.body?.expires_in;
      const refreshToken = stringOf(response.body?.refresh_token);
      const now = yield* Clock.currentTimeMillis;
      return {
        accessToken,
        ...(refreshToken === undefined ? {} : { refreshToken }),
        ...(typeof expiresIn === "number" ? { expiresAt: now + expiresIn * 1000 } : {}),
      };
    }
    // The error code only: some descriptions echo the request.
    const sent = stringOf(response.body?.error);
    const code = sent !== undefined && OAUTH_ERROR_CODES.has(sent) ? sent : "";
    return yield* new TodoCalendarError({
      ...(code === "invalid_grant" ? { rejected: true } : {}),
      detail:
        code === "invalid_client" || code === "unauthorized_client"
          ? "Google didn't accept the client. Check its client ID and secret."
          : `Google didn't accept the sign-in${code ? ` (${code})` : ""}. Connect again.`,
    });
  });

  /** A token good for a few more minutes, refreshed when it isn't or when Google refused it. */
  const freshToken = (refused?: string) =>
    lock.withPermits(1)(
      Effect.gen(function* () {
        const entry = yield* readStored;
        const now = yield* Clock.currentTimeMillis;
        if (entry === undefined || !hasGrant(entry, now)) return yield* notConnected();
        const rejected = refused !== undefined && refused === entry.accessToken;
        if (
          entry.accessToken !== undefined &&
          !rejected &&
          (entry.expiresAt === undefined || entry.expiresAt - now > REFRESH_MARGIN_MS)
        ) {
          return entry.accessToken;
        }
        if (entry.refreshToken === undefined) {
          if (!rejected && entry.accessToken !== undefined) return entry.accessToken;
          yield* writeStored(withoutGrant(entry)).pipe(Effect.ignore);
          return yield* notConnected();
        }
        // Read on every refresh, so a client secret edited in the store needs no restart.
        const refreshed = yield* tokenRequest(
          { grant_type: "refresh_token", refresh_token: entry.refreshToken },
          entry,
        ).pipe(Effect.result);
        if (refreshed._tag === "Failure") {
          const after = yield* Clock.currentTimeMillis;
          const usable =
            !rejected &&
            entry.accessToken !== undefined &&
            entry.expiresAt !== undefined &&
            entry.expiresAt > after;
          if (usable && entry.accessToken !== undefined) return entry.accessToken;
          if (refreshed.failure.rejected === true) {
            yield* writeStored(withoutGrant(entry)).pipe(Effect.ignore);
            yield* clearCaches;
            return yield* notConnected();
          }
          return yield* refreshed.failure;
        }
        const { expiresAt: _previous, ...kept } = entry;
        yield* writeStored({
          ...kept,
          ...refreshed.success,
          refreshToken: refreshed.success.refreshToken ?? entry.refreshToken,
        }).pipe(Effect.catch(() => Effect.logWarning("todo-calendar.save-failed")));
        return refreshed.success.accessToken;
      }),
    );

  /** A GET to the Calendar API, refreshing once when Google refuses the token. */
  const api = Effect.fn("TodoCalendar.api")(function* (path: string, params: URLSearchParams) {
    const url = `${API_BASE}${path}?${params.toString()}`;
    const get = (token: string) =>
      send(HttpClientRequest.bearerToken(HttpClientRequest.get(url), token), API_RESPONSE_BYTES);
    const token = yield* freshToken();
    let response = yield* get(token);
    if (response.status === 401) response = yield* get(yield* freshToken(token));
    if (response.status !== 200 || response.body === undefined) {
      return yield* fail(`Google Calendar answered ${response.status}.`);
    }
    return response.body;
  });

  const shownRows = sql`SELECT calendar_id, shown FROM todo_calendars`.pipe(
    Effect.flatMap(decodeShownRows),
    Effect.map((rows) => new Map(rows.map((row) => [row.calendar_id, row.shown === 1]))),
    Effect.mapError(() => fail("Couldn't read the calendar settings.")),
  );

  const fetchCalendars = Effect.gen(function* () {
    const calendars: Array<GoogleCalendar> = [];
    let pageToken: string | undefined;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const params = new URLSearchParams({ fields: CALENDAR_FIELDS });
      if (pageToken !== undefined) params.set("pageToken", pageToken);
      const body = yield* api("/users/me/calendarList", params);
      const decoded = Option.getOrUndefined(decodeCalendarPage(body));
      if (decoded === undefined)
        return yield* fail("Google Calendar sent a list it couldn't read.");
      for (const item of decoded.items ?? []) {
        if (item.id.trim() === "") continue;
        calendars.push({
          id: item.id,
          name: item.summaryOverride ?? item.summary ?? item.id,
          primary: item.primary === true,
          selected: item.selected === true,
        });
      }
      pageToken = decoded.nextPageToken;
      if (pageToken === undefined) break;
    }
    if (pageToken !== undefined) return yield* fail("Too many calendars to load.");
    return calendars;
  });

  /** Google's calendars with whether each is shown: the saved choice, else Google's own. */
  const calendarList = Effect.fn("TodoCalendar.calendarList")(function* () {
    yield* ready;
    const now = yield* Clock.currentTimeMillis;
    const held = calendarCache;
    const result =
      held !== undefined && now - held.at < CACHE_TTL_MS
        ? held.result
        : yield* Effect.cached(fetchCalendars);
    if (result !== held?.result) calendarCache = { at: now, result };
    const calendars = yield* result.pipe(
      Effect.tapError(() =>
        Effect.sync(() => {
          if (calendarCache?.result === result) calendarCache = undefined;
        }),
      ),
    );
    const shown = yield* shownRows;
    return calendars
      .map((calendar): TodoCalendarSummary => ({
        id: calendar.id,
        name: calendar.name,
        primary: calendar.primary,
        shown: shown.get(calendar.id) ?? (calendar.primary || calendar.selected),
      }))
      .toSorted((left, right) => Number(right.primary) - Number(left.primary));
  });

  const calendarEvents = Effect.fn("TodoCalendar.calendarEvents")(function* (
    calendarId: string,
    timeMin: string,
    timeMax: string,
  ) {
    const events: Array<TodoCalendarEvent> = [];
    let pageToken: string | undefined;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const params = new URLSearchParams({
        singleEvents: "true",
        orderBy: "startTime",
        timeMin,
        timeMax,
        maxAttendees: "1",
        maxResults: "250",
        fields: EVENT_FIELDS,
      });
      if (pageToken !== undefined) params.set("pageToken", pageToken);
      const body = yield* api(`/calendars/${encodeURIComponent(calendarId)}/events`, params);
      const decoded = Option.getOrUndefined(decodeEventPage(body));
      if (decoded === undefined)
        return yield* fail("Google Calendar sent events it couldn't read.");
      for (const item of decoded.items ?? []) {
        const google = Option.getOrUndefined(decodeEvent(item));
        const event = google === undefined ? null : toCalendarEvent(calendarId, google);
        if (event !== null) events.push(event);
      }
      pageToken = decoded.nextPageToken;
      if (pageToken === undefined) break;
    }
    if (pageToken !== undefined) return yield* fail("Too many events to load.");
    return events;
  });

  const fetchWindow = Effect.fn("TodoCalendar.fetchWindow")(function* (
    timeMin: string,
    timeMax: string,
  ) {
    const shown = (yield* calendarList()).filter((calendar) => calendar.shown);
    const results = yield* Effect.forEach(
      shown,
      (calendar) => calendarEvents(calendar.id, timeMin, timeMax).pipe(Effect.result),
      { concurrency: 4 },
    );
    const failures = results.flatMap((result) => (result._tag === "Failure" ? [result] : []));
    // One calendar that went away leaves the rest showing; all failing is a failure.
    const first = failures[0];
    if (first !== undefined && failures.length === results.length) {
      return yield* first.failure;
    }
    // Primary comes first, so a meeting on two shown calendars keeps the owner's own answer.
    const seen = new Set<string>();
    const events = results
      .flatMap((result) => (result._tag === "Success" ? result.success : []))
      .filter((event) => {
        if (event.response === "declined" || seen.has(event.id)) return false;
        seen.add(event.id);
        return true;
      })
      .toSorted(
        (left, right) =>
          Number(right.allDay) - Number(left.allDay) ||
          Date.parse(left.start) - Date.parse(right.start),
      );
    return { events, connected: true, incomplete: failures.length > 0 || shown.length === 0 };
  });

  const events: TodoCalendar["Service"]["events"] = Effect.fn("TodoCalendar.events")(
    function* (window) {
      const min = Option.getOrUndefined(DateTime.make(window.timeMin));
      const max = Option.getOrUndefined(DateTime.make(window.timeMax));
      const span =
        min === undefined || max === undefined
          ? Number.NaN
          : DateTime.toEpochMillis(max) - DateTime.toEpochMillis(min);
      if (min === undefined || max === undefined || !(span > 0 && span <= MAX_WINDOW_MS)) {
        return yield* fail("Ask for a window of up to a week.");
      }
      if (!hasGrant(yield* readStored, yield* Clock.currentTimeMillis)) {
        return { connected: false, incomplete: true, events: [] };
      }
      // One spelling per instant, so the cache and Google see the same window.
      const timeMin = DateTime.formatIso(DateTime.toUtc(min));
      const timeMax = DateTime.formatIso(DateTime.toUtc(max));
      const key = `${timeMin}/${timeMax}`;
      const now = yield* Clock.currentTimeMillis;
      for (const [cached, entry] of eventCache) {
        if (now - entry.at >= CACHE_TTL_MS) eventCache.delete(cached);
      }
      const held = eventCache.get(key);
      // Callers asking for the same window while a fetch runs share it.
      const result = held?.result ?? (yield* Effect.cached(fetchWindow(timeMin, timeMax)));
      if (held === undefined) eventCache.set(key, { at: now, result });
      const windowResult = yield* result.pipe(
        Effect.tapError(() =>
          Effect.sync(() => {
            if (eventCache.get(key)?.result === result) eventCache.delete(key);
          }),
        ),
      );
      if (windowResult.incomplete && eventCache.get(key)?.result === result) eventCache.delete(key);
      return windowResult;
    },
  );

  const status: TodoCalendar["Service"]["status"] = Effect.fn("TodoCalendar.status")(function* () {
    const before = yield* readStored;
    if (!hasGrant(before, yield* Clock.currentTimeMillis)) {
      return { connected: false, hasClient: before !== undefined, calendars: [] };
    }
    const calendars = yield* calendarList().pipe(
      Effect.map((list): ReadonlyArray<TodoCalendarSummary> | null => list),
      Effect.orElseSucceed(() => null),
    );
    // Listing may have found the grant refused and forgotten it.
    const after = yield* readStored;
    const connected = hasGrant(after, yield* Clock.currentTimeMillis);
    return {
      connected,
      hasClient: after !== undefined,
      calendars: connected ? calendars : [],
    };
  });

  const connect: TodoCalendar["Service"]["connect"] = Effect.fn("TodoCalendar.connect")(
    function* (input) {
      const typed =
        input.clientId !== undefined && input.clientSecret !== undefined
          ? { clientId: input.clientId, clientSecret: input.clientSecret }
          : undefined;
      if (
        typed === undefined &&
        (input.clientId !== undefined || input.clientSecret !== undefined)
      ) {
        return yield* fail("Give both the client ID and the client secret.");
      }
      const clientId = typed?.clientId ?? (yield* readStored)?.clientId;
      if (clientId === undefined) {
        return yield* fail("Add your Google client ID and secret to connect.");
      }
      // Nothing listens here: the user pastes back the address the browser was sent to.
      const port = yield* random.intBetween(20_000, 60_000);
      const redirectUri = `http://127.0.0.1:${port}/callback`;
      const verifier = yield* randomText(32);
      const state = yield* randomText(16);
      const challenge = Base64Url.encode(
        yield* digest.digest(Digest.sha256, new TextEncoder().encode(verifier)),
      );
      const authorization = new URL(AUTHORIZATION_ENDPOINT);
      const params = authorization.searchParams;
      params.set("response_type", "code");
      params.set("client_id", clientId);
      params.set("redirect_uri", redirectUri);
      params.set("scope", SCOPE);
      params.set("state", state);
      params.set("code_challenge", challenge);
      params.set("code_challenge_method", "S256");
      // A refresh token comes only with offline access, and on a re-connect only with consent.
      params.set("access_type", "offline");
      params.set("prompt", "consent");
      pending = {
        startedAt: yield* Clock.currentTimeMillis,
        state,
        verifier,
        redirectUri,
        client: typed,
      };
      return { authorizationUrl: authorization.toString() };
    },
  );

  const complete: TodoCalendar["Service"]["complete"] = Effect.fn("TodoCalendar.complete")(
    function* (callbackUrl) {
      const attempt = pending;
      const disconnectsAtStart = disconnects;
      const now = yield* Clock.currentTimeMillis;
      if (attempt === undefined || now - attempt.startedAt > PENDING_TTL_MS) {
        if (pending === attempt) pending = undefined;
        return yield* startAgain();
      }
      const callback = parsePasted(callbackUrl);
      if (callback === undefined) {
        return yield* fail("That isn't an address. Paste the whole address from your browser.");
      }
      if (
        `${callback.origin}${callback.pathname}` !== attempt.redirectUri ||
        callback.searchParams.get("state") !== attempt.state
      ) {
        return yield* fail(
          "That address isn't from this sign-in. Paste the address your browser went to after you approved.",
        );
      }
      const code = callback.searchParams.get("code");
      if (code === null) {
        return yield* fail(
          callback.searchParams.get("error") === "access_denied"
            ? "Connecting Google Calendar was declined."
            : "Google didn't finish the sign-in. Connect again.",
        );
      }
      const client = attempt.client ?? (yield* readStored);
      if (client === undefined) return yield* startAgain();
      const granted = yield* tokenRequest(
        {
          grant_type: "authorization_code",
          code,
          redirect_uri: attempt.redirectUri,
          code_verifier: attempt.verifier,
        },
        client,
      );
      yield* lock.withPermits(1)(
        Effect.gen(function* () {
          if (pending !== attempt || disconnects !== disconnectsAtStart) {
            return yield* startAgain();
          }
          yield* writeStored({
            clientId: client.clientId,
            clientSecret: client.clientSecret,
            ...granted,
          }).pipe(Effect.mapError(() => fail("Couldn't save the Google Calendar connection.")));
          pending = undefined;
        }),
      );
      yield* clearCaches;
    },
  );

  const disconnect: TodoCalendar["Service"]["disconnect"] = Effect.fn("TodoCalendar.disconnect")(
    function* () {
      yield* lock.withPermits(1)(
        Effect.gen(function* () {
          disconnects += 1;
          pending = undefined;
          const entry = yield* readStored;
          if (entry === undefined) return undefined;
          yield* writeStored(withoutGrant(entry)).pipe(
            Effect.mapError(() => fail("Couldn't disconnect Google Calendar.")),
          );
        }),
      );
      yield* clearCaches;
    },
  );

  const show: TodoCalendar["Service"]["show"] = Effect.fn("TodoCalendar.show")(
    function* (calendarId, shown) {
      yield* ready;
      yield* sql`
      INSERT INTO todo_calendars (calendar_id, shown) VALUES (${calendarId}, ${shown ? 1 : 0})
      ON CONFLICT (calendar_id) DO UPDATE SET shown = excluded.shown
    `.pipe(Effect.mapError(() => fail("Couldn't save which calendars are shown.")));
      eventCache.clear();
    },
  );

  return TodoCalendar.of({ status, connect, complete, disconnect, show, events });
});

/** Without an HTTP client, so tests can stand in for Google. */
export const layerWithoutHttp = Layer.effect(TodoCalendar, make);

export const layer = layerWithoutHttp.pipe(Layer.provide(FetchHttpClient.layer));

const requestError = (error: TodoCalendarError) =>
  new TodoCalendarRequestError({ message: error.message });

/** The WebSocket handlers for the calendar RPCs. The service's messages are safe to send. */
export const rpcHandlers = (calendar: TodoCalendar["Service"]) => {
  const status = (_input: TodoCalendarStatusInput) =>
    calendar.status().pipe(Effect.mapError(requestError));
  return {
    [WS_METHODS.todosCalendarStatus]: status,
    [WS_METHODS.todosCalendarConnect]: (input: TodoCalendarConnectInput) =>
      calendar.connect(input).pipe(Effect.mapError(requestError)),
    [WS_METHODS.todosCalendarComplete]: (input: TodoCalendarCompleteInput) =>
      calendar
        .complete(input.callbackUrl)
        .pipe(Effect.mapError(requestError), Effect.andThen(status({}))),
    [WS_METHODS.todosCalendarDisconnect]: (_input: TodoCalendarDisconnectInput) =>
      calendar.disconnect().pipe(Effect.mapError(requestError), Effect.andThen(status({}))),
    [WS_METHODS.todosCalendarShow]: (input: TodoCalendarShowInput) =>
      calendar
        .show(input.calendarId, input.shown)
        .pipe(Effect.mapError(requestError), Effect.andThen(status({}))),
    [WS_METHODS.todosCalendarEvents]: (input: TodoCalendarEventsInput) =>
      calendar.events(input).pipe(Effect.mapError(requestError)),
  };
};
