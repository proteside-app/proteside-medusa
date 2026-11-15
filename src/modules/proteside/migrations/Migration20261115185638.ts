import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261115185638 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "proteside_setting" ("id" text not null, "sdk_key" text null, "site_url" text null, "pages" jsonb null, "custom_patterns" text null, "channel" text check ("channel" in ('dashboard', 'stable', 'latest')) not null default 'dashboard', "calibration" integer null, "revalidate_hours" integer not null default 12, "embed_rules" boolean not null default true, "state" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "proteside_setting_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_proteside_setting_deleted_at" ON "proteside_setting" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "proteside_setting" cascade;`);
  }

}
