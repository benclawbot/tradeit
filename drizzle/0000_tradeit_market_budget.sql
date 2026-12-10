-- One aggregate row only: no identities, symbols, request URLs, or market data.
CREATE TABLE IF NOT EXISTS tradeit_market_minute_budget (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  minute INTEGER NOT NULL,
  used_units INTEGER NOT NULL CHECK (used_units >= 0)
);
