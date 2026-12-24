DROP TABLE contract_prices;
DROP INDEX uq_contracts_active_name;
DROP TABLE contracts;

-- Voided orders get their money back from the rows a void keeps; deleted orders become visible again.
UPDATE orders SET
  total_centavos = base_centavos
    + (SELECT coalesce(sum(amount_centavos), 0) FROM order_adjustments WHERE order_id = orders.id),
  paid_centavos = (SELECT coalesce(sum(amount_centavos), 0) FROM payments WHERE order_id = orders.id)
WHERE voided_at IS NOT NULL;
ALTER TABLE orders DROP COLUMN deleted_at;
ALTER TABLE orders DROP COLUMN voided_at;
