CREATE TABLE `memory_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`source` text DEFAULT 'chat' NOT NULL,
	`content` text NOT NULL,
	`embedding` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `memory_entries_user_id_created_at_idx` ON `memory_entries` (`user_id`,`created_at`);
