import "../test-setup";
import { expect, test } from "bun:test";
import { DEFAULT_PORT, serverPort } from "./port";

test("the default port is 3210", () => {
  expect(DEFAULT_PORT).toBe(3210);
  expect(serverPort({})).toBe(3210);
});

test("PORT overrides the default", () => {
  expect(serverPort({ PORT: "4000" })).toBe(4000);
});
