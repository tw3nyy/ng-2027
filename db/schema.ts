import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const party = sqliteTable("party", {
  id: integer().primaryKey(),
  revision: integer().notNull(),
  data: text().notNull(),
});
