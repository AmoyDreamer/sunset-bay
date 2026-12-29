-- Existing players and older clients use the normal heartbeat deadline.
ALTER TABLE bay_players ADD COLUMN main_thread INTEGER NOT NULL DEFAULT 0 CHECK (main_thread IN (0,1));
