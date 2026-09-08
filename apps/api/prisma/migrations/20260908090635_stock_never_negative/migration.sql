-- Stock can never be negative. There is no such thing as minus one t-shirt.
--
-- The rule lives in the database, not only in a service, because stock is
-- decremented from more than one place (a manual sale, an inventory edit, a
-- future webhook) and a constraint is the only thing that holds when one of
-- them gets it wrong. A NULL stock is untracked stock and stays allowed.

-- Clean up anything already below zero before the constraint refuses to apply.
UPDATE "product_variants" SET "stock" = 0 WHERE "stock" < 0;

ALTER TABLE "product_variants"
  ADD CONSTRAINT "product_variants_stock_non_negative"
  CHECK ("stock" IS NULL OR "stock" >= 0);
