-- Rollback for 20260730024130_subscriptions_register
-- Purely additive migration -- reverse in dependency order: the
-- referencing table first (recurring_item_renewals), then the table it
-- references (recurring_items), then the enum only recurring_items used.

DROP TABLE IF EXISTS "recurring_item_renewals";
DROP TABLE IF EXISTS "recurring_items";
DROP TYPE IF EXISTS "RecurringCycle";
