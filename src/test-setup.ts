// Preloaded by `bun test` (bunfig.toml) before any test file. Without it, bun test runs in UTC,
// where a rule that slips from local time to UTC still passes. A zone far from UTC makes such a slip
// fail. Setting it on process.env also passes it to processes the tests spawn (scripts/stats.ts),
// so a test and its child agree on what "today" is.
process.env.TZ = "Asia/Tokyo";
