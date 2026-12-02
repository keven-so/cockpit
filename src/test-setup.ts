// Every test file that depends on local time imports this file first, so the pin holds however
// `bun test` is started (a bunfig.toml preload is skipped from a subdirectory), and carries a guard
// test that fails if its own import is missing. Without it, bun test runs in UTC,
// where a rule that slips from local time to UTC still passes. A zone far from UTC makes such a slip
// fail. A test that spawns a process must pass TZ to it by name (see the stats helper in
// app.test.ts): on Windows, spreading process.env does not carry a TZ set at runtime.
process.env.TZ = "Asia/Tokyo";
