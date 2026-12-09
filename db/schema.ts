import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";

export const courts = sqliteTable("courts", {
  id: text().primaryKey(), sport: text().notNull(), name: text().notNull().unique(), rate: integer().notNull(),
  active: integer().notNull().default(1),
});
export const bookings = sqliteTable("bookings", {
  id: text().primaryKey(), token: text().notNull().unique(), court: text().notNull().references(() => courts.id),
  day: text().notNull(), start: integer().notNull(), end: integer().notNull(), name: text().notNull(),
  phone: text().notNull(), otp: text().notNull().unique(), state: text().notNull(), expires: integer().notNull(),
  amount: integer().notNull(), reference: text().unique(), demo: integer().notNull(),
  // Unique code (Rp1–999) included in amount once WhatsApp is verified; note holds the rejection reason.
  code: integer().notNull().default(0), note: text(),
  // Random browser ID: with phone, limits each customer to one active booking per play date.
  device: text(),
}, (t) => [index("schedule_idx").on(t.court, t.day, t.start), index("bookings_day_phone").on(t.day, t.phone),
  index("bookings_day_device").on(t.day, t.device)]);

export const courtBlocks = sqliteTable("court_blocks", {
  id: text().primaryKey(),
  court: text().notNull().references(() => courts.id),
  start: integer().notNull(),
  end: integer().notNull(),
  first_day: text().notNull(),
  last_day: text(),
  // Bit 0 is Sunday, matching SQLite strftime('%w').
  weekday_mask: integer().notNull(),
  weekly: integer().notNull(),
  demo: integer().notNull(),
}, (table) => [index("court_blocks_by_court").on(table.court, table.demo, table.first_day)]);

// Key-value settings managed from the admin console, e.g. the QRIS image.
export const settings = sqliteTable("settings", {
  key: text().primaryKey(), value: text().notNull(), updated: integer().notNull(),
});

// Admins added by the superadmin (ADMIN_KEY holder); they log in with a reverse WhatsApp OTP from their own number.
export const admins = sqliteTable("admins", {
  id: text().primaryKey(), name: text().notNull(), phone: text().notNull().unique(), created: integer().notNull(),
});

// One row per WhatsApp login attempt: admin is null until the code arrives from a registered number,
// then the same (hashed) token is the admin's session until expires.
export const adminSessions = sqliteTable("admin_sessions", {
  id: text().primaryKey(), secret: text().notNull().unique(), otp: text().notNull().unique(),
  admin: text().references(() => admins.id, { onDelete: "cascade" }), expires: integer().notNull(),
  // The registered number the login code was issued for; only that number may send it.
  phone: text(),
}, (t) => [index("admin_sessions_admin").on(t.admin)]);
