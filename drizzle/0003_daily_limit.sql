ALTER TABLE `bookings` ADD `device` text;--> statement-breakpoint
CREATE INDEX `bookings_day_phone` ON `bookings` (`day`,`phone`);--> statement-breakpoint
CREATE INDEX `bookings_day_device` ON `bookings` (`day`,`device`);
