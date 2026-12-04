// The API server's port: PORT when set, otherwise 3210 (3000 is too often taken by other local tools).
// Kept free of Bun-only APIs: vite.config.ts imports it so dev and production agree.
export const DEFAULT_PORT = 3210;

export function serverPort(env: Record<string, string | undefined> = process.env): number {
  return Number(env.PORT ?? DEFAULT_PORT);
}
