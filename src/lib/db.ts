import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

const schema = `
  CREATE TABLE IF NOT EXISTS profile (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    json TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS jobs (
    uuid TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    company TEXT,
    salary_min INTEGER,
    salary_max INTEGER,
    salary_type TEXT,
    district TEXT,
    employment_types TEXT,
    position_level TEXT,
    categories TEXT,
    skills_json TEXT,
    description_html TEXT,
    description_complete INTEGER NOT NULL DEFAULT 0,
    posted_at TEXT,
    expires_at TEXT,
    url TEXT,
    first_seen_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'new',
    prescore INTEGER
  );
  CREATE TABLE IF NOT EXISTS applications (
    job_uuid TEXT PRIMARY KEY REFERENCES jobs(uuid),
    stage TEXT NOT NULL,
    applied_at TEXT,
    interview_at TEXT,
    updated_at TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS analyses (
    job_uuid TEXT PRIMARY KEY REFERENCES jobs(uuid),
    requirements_json TEXT NOT NULL,
    match_json TEXT NOT NULL,
    score INTEGER,
    summary TEXT NOT NULL,
    model TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS suggestions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    value TEXT NOT NULL,
    rationale TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS pulls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at TEXT NOT NULL,
    ok INTEGER NOT NULL,
    keywords_json TEXT NOT NULL,
    new_count INTEGER NOT NULL,
    error TEXT
  );
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`;

type GlobalWithDB = typeof globalThis & {
  hantaDB?: Database.Database;
  hantaDBPath?: string;
};

export function getDB(): Database.Database {
  const dbPath = resolve(process.cwd(), "data/hanta.db");
  const globalForDB = globalThis as GlobalWithDB;

  if (globalForDB.hantaDB?.open && globalForDB.hantaDBPath === dbPath) {
    return globalForDB.hantaDB;
  }

  mkdirSync(dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(schema);
  const jobColumns = db.pragma("table_info(jobs)") as Array<{ name: string }>;
  if (!jobColumns.some((column) => column.name === "salary_type")) {
    db.exec("ALTER TABLE jobs ADD COLUMN salary_type TEXT");
  }
  if (!jobColumns.some((column) => column.name === "district")) {
    db.exec("ALTER TABLE jobs ADD COLUMN district TEXT");
  }
  if (!jobColumns.some((column) => column.name === "description_complete")) {
    db.exec("ALTER TABLE jobs ADD COLUMN description_complete INTEGER NOT NULL DEFAULT 0");
  }
  const profileColumns = db.pragma("table_info(profile)") as Array<{ name: string }>;
  if (!profileColumns.some((column) => column.name === "revision")) {
    db.exec("ALTER TABLE profile ADD COLUMN revision INTEGER NOT NULL DEFAULT 0");
  }
  const applicationColumns = db.pragma("table_info(applications)") as Array<{ name: string }>;
  if (!applicationColumns.some((column) => column.name === "interview_at")) {
    db.exec("ALTER TABLE applications ADD COLUMN interview_at TEXT");
  }

  globalForDB.hantaDB = db;
  globalForDB.hantaDBPath = dbPath;
  return db;
}
