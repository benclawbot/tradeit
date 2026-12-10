CREATE TABLE IF NOT EXISTS research_sec_gate (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  last_ms INTEGER NOT NULL
);
