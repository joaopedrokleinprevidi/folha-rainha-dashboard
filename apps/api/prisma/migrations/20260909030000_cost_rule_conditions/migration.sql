-- Um custo pode existir so em certas vendas.
--
-- "Embalagem de envio nao vale no balcao", "brinde da campanha so no Pix". Os
-- dois arrays vazios significam SEMPRE, que e o caso comum e nao pode exigir
-- preenchimento — por isso o default e o array vazio, e nao NULL.
--
-- Aditivo: nenhuma regra existente muda de comportamento.

ALTER TABLE "cost_rules"
  ADD COLUMN "paymentMethods" "PaymentMethodKind"[] DEFAULT ARRAY[]::"PaymentMethodKind"[],
  ADD COLUMN "channels" "OrderChannel"[] DEFAULT ARRAY[]::"OrderChannel"[];

UPDATE "cost_rules" SET "paymentMethods" = ARRAY[]::"PaymentMethodKind"[] WHERE "paymentMethods" IS NULL;
UPDATE "cost_rules" SET "channels" = ARRAY[]::"OrderChannel"[] WHERE "channels" IS NULL;

ALTER TABLE "cost_rules"
  ALTER COLUMN "paymentMethods" SET NOT NULL,
  ALTER COLUMN "channels" SET NOT NULL;
