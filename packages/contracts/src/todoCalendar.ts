import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";

/** The calendar owner's answer to an invitation. */
export const TodoCalendarResponse = Schema.Literals([
  "needsAction",
  "declined",
  "tentative",
  "accepted",
]);
export type TodoCalendarResponse = typeof TodoCalendarResponse.Type;

/** A read-only copy of one Google Calendar event. */
export const TodoCalendarEvent = Schema.Struct({
  id: TrimmedNonEmptyString,
  calendarId: TrimmedNonEmptyString,
  /** Empty when the calendar shares only free and busy times. */
  title: Schema.String,
  /** An instant for a timed event; for an all-day event, its first day as `YYYY-MM-DD`. */
  start: Schema.String,
  /** Exclusive: an instant, or for an all-day event the day after its last. */
  end: Schema.String,
  allDay: Schema.Boolean,
  /** Null when the event has no guest list, so it is the calendar's own. */
  response: Schema.NullOr(TodoCalendarResponse),
  transparency: Schema.Literals(["busy", "free"]),
  /** Someone other than the calendar owner, rooms aside, is invited. */
  hasOthers: Schema.Boolean,
  htmlLink: Schema.NullOr(Schema.String),
});
export type TodoCalendarEvent = typeof TodoCalendarEvent.Type;

export const TodoCalendarSummary = Schema.Struct({
  id: TrimmedNonEmptyString,
  name: Schema.String,
  shown: Schema.Boolean,
  primary: Schema.Boolean,
});
export type TodoCalendarSummary = typeof TodoCalendarSummary.Type;

export const TodoCalendarStatus = Schema.Struct({
  connected: Schema.Boolean,
  /** A Google client ID and secret are saved, so connecting needs no form. */
  hasClient: Schema.Boolean,
  /** Null when connected but Google could not be reached for the list. */
  calendars: Schema.NullOr(Schema.Array(TodoCalendarSummary)),
});
export type TodoCalendarStatus = typeof TodoCalendarStatus.Type;

export const TodoCalendarStatusInput = Schema.Struct({});
export type TodoCalendarStatusInput = typeof TodoCalendarStatusInput.Type;

/** Without a client, the one saved before is used. */
export const TodoCalendarConnectInput = Schema.Struct({
  clientId: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(512))),
  clientSecret: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(512))),
});
export type TodoCalendarConnectInput = typeof TodoCalendarConnectInput.Type;

export const TodoCalendarConnectResult = Schema.Struct({
  authorizationUrl: Schema.String,
});
export type TodoCalendarConnectResult = typeof TodoCalendarConnectResult.Type;

export const TodoCalendarCompleteInput = Schema.Struct({
  callbackUrl: Schema.String.check(Schema.isMaxLength(16_384)),
});
export type TodoCalendarCompleteInput = typeof TodoCalendarCompleteInput.Type;

export const TodoCalendarDisconnectInput = Schema.Struct({});
export type TodoCalendarDisconnectInput = typeof TodoCalendarDisconnectInput.Type;

export const TodoCalendarShowInput = Schema.Struct({
  calendarId: TrimmedNonEmptyString,
  shown: Schema.Boolean,
});
export type TodoCalendarShowInput = typeof TodoCalendarShowInput.Type;

/** Instants with an offset, so the day is the asking browser's. */
export const TodoCalendarEventsInput = Schema.Struct({
  timeMin: TrimmedNonEmptyString,
  timeMax: TrimmedNonEmptyString,
});
export type TodoCalendarEventsInput = typeof TodoCalendarEventsInput.Type;

export const TodoCalendarEventsResult = Schema.Struct({
  connected: Schema.Boolean,
  incomplete: Schema.Boolean,
  events: Schema.Array(TodoCalendarEvent),
});
export type TodoCalendarEventsResult = typeof TodoCalendarEventsResult.Type;

export class TodoCalendarRequestError extends Schema.TaggedError<TodoCalendarRequestError>()(
  "TodoCalendarRequestError",
  { message: Schema.String },
) {}
