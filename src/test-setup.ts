// Preloaded by `bun test` (bunfig.toml) before any test file. Without it, bun test runs in UTC,
// where a rule that slips from local time to UTC still passes. A zone far from UTC makes such a slip
// fail. A test that spawns a process must pass TZ to it by name (see the stats helper in
// app.test.ts): on Windows, spreading process.env does not carry a TZ set at runtime.
process.env.TZ = "Asia/Tokyo";
