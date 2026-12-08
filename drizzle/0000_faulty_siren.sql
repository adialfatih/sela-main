CREATE TABLE `bookings` (
	`id` text PRIMARY KEY NOT NULL,
	`token` text NOT NULL,
	`court` text NOT NULL,
	`day` text NOT NULL,
	`start` integer NOT NULL,
	`end` integer NOT NULL,
	`name` text NOT NULL,
	`phone` text NOT NULL,
	`otp` text NOT NULL,
	`state` text NOT NULL,
	`expires` integer NOT NULL,
	`amount` integer NOT NULL,
	`reference` text,
	`demo` integer NOT NULL,
	FOREIGN KEY (`court`) REFERENCES `courts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bookings_token_unique` ON `bookings` (`token`);--> statement-breakpoint
CREATE UNIQUE INDEX `bookings_otp_unique` ON `bookings` (`otp`);--> statement-breakpoint
CREATE UNIQUE INDEX `bookings_reference_unique` ON `bookings` (`reference`);--> statement-breakpoint
CREATE INDEX `schedule_idx` ON `bookings` (`court`,`day`,`start`);--> statement-breakpoint
CREATE TABLE `courts` (
	`id` text PRIMARY KEY NOT NULL,
	`sport` text NOT NULL,
	`name` text NOT NULL,
	`rate` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `courts_name_unique` ON `courts` (`name`);