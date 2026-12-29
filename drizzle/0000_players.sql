CREATE TABLE bay_players (
  code TEXT NOT NULL,
  pid TEXT NOT NULL,
  ticket TEXT NOT NULL,
  nickname TEXT NOT NULL,
  joined INTEGER NOT NULL,
  touched INTEGER NOT NULL,
  state TEXT,
  ready INTEGER NOT NULL DEFAULT 0,
  heat TEXT NOT NULL DEFAULT '',
  start_ms INTEGER NOT NULL DEFAULT 0,
  lane REAL,
  progress TEXT,
  PRIMARY KEY(code,pid)
);
--> statement-breakpoint
CREATE INDEX bay_last_seen ON bay_players(touched);
