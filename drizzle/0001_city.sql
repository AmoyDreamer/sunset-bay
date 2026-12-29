ALTER TABLE bay_players ADD COLUMN city TEXT;
--> statement-breakpoint
ALTER TABLE bay_players ADD COLUMN crew TEXT;
--> statement-breakpoint
ALTER TABLE bay_players ADD COLUMN direct INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE bay_players ADD COLUMN signals TEXT;
