declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    MIGRATIONS: { name: string; queries: string[] }[];
  }
}
