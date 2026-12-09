CREATE TABLE `admins` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`phone` text NOT NULL,
	`created` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `admins_phone_unique` ON `admins` (`phone`);--> statement-breakpoint
CREATE TABLE `admin_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`secret` text NOT NULL,
	`otp` text NOT NULL,
	`admin` text,
	`expires` integer NOT NULL,
	FOREIGN KEY (`admin`) REFERENCES `admins`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `admin_sessions_secret_unique` ON `admin_sessions` (`secret`);--> statement-breakpoint
CREATE UNIQUE INDEX `admin_sessions_otp_unique` ON `admin_sessions` (`otp`);--> statement-breakpoint
CREATE INDEX `admin_sessions_admin` ON `admin_sessions` (`admin`);
