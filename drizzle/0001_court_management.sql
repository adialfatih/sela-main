CREATE TABLE `court_blocks` (
	`id` text PRIMARY KEY NOT NULL,
	`court` text NOT NULL,
	`start` integer NOT NULL,
	`end` integer NOT NULL,
	`first_day` text NOT NULL,
	`last_day` text,
	`weekday_mask` integer NOT NULL,
	`weekly` integer NOT NULL,
	`demo` integer NOT NULL,
	FOREIGN KEY (`court`) REFERENCES `courts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `court_blocks_by_court` ON `court_blocks` (`court`,`demo`,`first_day`);--> statement-breakpoint
ALTER TABLE `courts` ADD `active` integer DEFAULT 1 NOT NULL;