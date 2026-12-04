import "../test-setup";
import { afterEach, beforeEach, expect, test } from "bun:test";
import type { Database } from "bun:sqlite";
import { countEvents, morningsOpened, openDb, readSourceCache, recordEvent, saveSourceCache } from "./db";

// Every time is built with the local Date constructor, in the zone src/test-setup.ts pins.
const now = new Date(2026, 0, 15, 12, 0);
const at = (day: number, hour: number, minute = 0) => new Date(2026, 0, day, hour, minute);

let db: Database;

beforeEach(() => {
  db = openDb(":memory:");
});

afterEach(() => {
  db.close();
});

test("tests run in the pinned zone, not UTC", () => {
  expect(new Date(2026, 0, 15).getTimezoneOffset()).toBe(-540);
});

test("no opens means no mornings", () => {
  expect(morningsOpened(db, now)).toBe(0);
});

test("several opens in one morning count that morning once", () => {
  for (const t of [at(15, 8), at(15, 8, 30), at(15, 9, 59)]) recordEvent(db, "opened", t);
  expect(morningsOpened(db, now)).toBe(1);
});

test("an open at or after 10:00 is recorded but not counted", () => {
  recordEvent(db, "opened", at(15, 10));
  recordEvent(db, "opened", at(15, 15));
  expect(countEvents(db).opened).toBe(2);
  expect(morningsOpened(db, now)).toBe(0);
});

test("the window is today and the six days before it", () => {
  recordEvent(db, "opened", at(15, 9)); // today
  recordEvent(db, "opened", at(9, 0, 30)); // six days before, just after local midnight
  recordEvent(db, "opened", at(8, 9)); // seven days before: outside
  recordEvent(db, "opened", at(16, 9)); // tomorrow: outside
  expect(morningsOpened(db, now)).toBe(2);
});

test("a morning open on every day of the window counts 7", () => {
  for (let day = 9; day <= 15; day++) {
    recordEvent(db, "opened", at(day, 7));
    recordEvent(db, "opened", at(day, 9, 45));
    recordEvent(db, "opened", at(day, 18));
  }
  expect(morningsOpened(db, now)).toBe(7);
});

test("a source with nothing cached reads as null", () => {
  expect(readSourceCache(db, "calendar", now)).toBeNull();
});

test("a cached response read the same local day is today's, and a second save replaces the first", () => {
  saveSourceCache(db, "calendar", "first", at(15, 8));
  saveSourceCache(db, "calendar", "second", at(15, 9));
  expect(readSourceCache(db, "calendar", now)).toEqual({ body: "second", fetchedAt: at(15, 9).toISOString(), today: true });
});

test("a response cached late yesterday is not today's just after local midnight", () => {
  saveSourceCache(db, "calendar", "[]", at(14, 23, 30));
  expect(readSourceCache(db, "calendar", at(15, 0, 10))?.today).toBe(false);
});
