import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

let databaseUrl = process.env.DATABASE_URL || "postgresql://postgres.gdzgxwidzkmeetiopbkk:Kratagya%40%23%2421@aws-0-ap-northeast-2.pooler.supabase.com:5432/postgres";

// Fix direct Supabase host to active IPv4-compatible pooler if needed
if (databaseUrl.includes("db.gdzgxwidzkmeetiopbkk.supabase.co")) {
  databaseUrl = databaseUrl
    .replace("postgres:Kratagya", "postgres.gdzgxwidzkmeetiopbkk:Kratagya")
    .replace("db.gdzgxwidzkmeetiopbkk.supabase.co:5432", "aws-0-ap-northeast-2.pooler.supabase.com:5432")
    .replace("db.gdzgxwidzkmeetiopbkk.supabase.co:6543", "aws-0-ap-northeast-2.pooler.supabase.com:5432");
}

export const pool = new Pool({
  connectionString: databaseUrl,
  ssl: { rejectUnauthorized: false },
});

export const db = drizzle(pool);
