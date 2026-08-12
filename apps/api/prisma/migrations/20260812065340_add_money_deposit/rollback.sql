-- Rollback for 20260812065340_add_money_deposit
-- Purely additive migration (1 new table, 1 new dedicated enum, no
-- changes to any existing table's own columns -- the reverse relations
-- added to Founder/MoneyAccount/JournalEntry are Prisma-only, backed by
-- the FK columns that already live on money_deposits itself) -- drop the
-- table before its enum.

DROP TABLE IF EXISTS "money_deposits";

DROP TYPE IF EXISTS "MoneyDepositReason";
