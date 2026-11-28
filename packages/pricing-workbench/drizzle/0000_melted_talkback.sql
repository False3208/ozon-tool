CREATE TABLE `listing_revisions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`listing_id` text NOT NULL,
	`owner_id` text NOT NULL,
	`revision` integer NOT NULL,
	`snapshot_json` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `listing_revision_unique` ON `listing_revisions` (`listing_id`,`revision`);--> statement-breakpoint
CREATE INDEX `listing_revision_owner` ON `listing_revisions` (`owner_id`,`listing_id`);--> statement-breakpoint
CREATE TABLE `listings` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`shop` text NOT NULL,
	`sku` text NOT NULL,
	`name` text NOT NULL,
	`model` text NOT NULL,
	`status` text NOT NULL,
	`listed_at` text NOT NULL,
	`ozon_url` text NOT NULL,
	`supplier` text NOT NULL,
	`supplier_url` text NOT NULL,
	`notes` text NOT NULL,
	`product_json` text NOT NULL,
	`summary_json` text NOT NULL,
	`revision` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `listings_owner_shop_sku` ON `listings` (`owner_id`,`shop`,`sku`);--> statement-breakpoint
CREATE INDEX `listings_owner_updated` ON `listings` (`owner_id`,`updated_at`);