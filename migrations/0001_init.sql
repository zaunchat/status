-- One row per service: the state between runs.
CREATE TABLE current (
  service TEXT PRIMARY KEY,
  raw TEXT NOT NULL,
  confirmed TEXT NOT NULL,
  latency_ms INTEGER,
  detail TEXT NOT NULL DEFAULT '',
  checked_at INTEGER NOT NULL,
  since INTEGER NOT NULL,
  recent TEXT NOT NULL DEFAULT '[]',
  incident_id INTEGER
);

-- One row per service and UTC day: counts of runs by verdict, latency, worst shown verdict.
CREATE TABLE daily (
  service TEXT NOT NULL,
  day TEXT NOT NULL,
  total INTEGER NOT NULL,
  up INTEGER NOT NULL,
  degraded INTEGER NOT NULL,
  down INTEGER NOT NULL,
  lat_sum INTEGER NOT NULL,
  lat_n INTEGER NOT NULL,
  worst TEXT NOT NULL,
  PRIMARY KEY (service, day)
) WITHOUT ROWID;
CREATE INDEX daily_day ON daily (day);

-- Automatic incidents: opened after a failing streak, resolved after a good one.
CREATE TABLE incidents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  service TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  resolved_at INTEGER,
  detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX incidents_started ON incidents (started_at DESC);

CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
