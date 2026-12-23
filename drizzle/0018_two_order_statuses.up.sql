-- Owner, 2026-12-23: orders are only Unclaimed or Claimed. Unclaimed is stored as 'received', which
-- the status CHECK already allows, so the orders table is not rebuilt.
UPDATE orders SET status = 'received' WHERE status IN ('washing', 'ready');
