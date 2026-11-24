ALTER TABLE wallet_transfers DROP CONSTRAINT wallet_transfers_type_check;
ALTER TABLE wallet_transfers ADD CONSTRAINT wallet_transfers_type_check CHECK (type IN ('transfer', 'approve', 'swap', 'bridge'));
ALTER TABLE wallet_transfers ADD COLUMN to_chain_id INTEGER NOT NULL DEFAULT 0;
ALTER TABLE wallet_transfers ADD COLUMN to_status TEXT NOT NULL DEFAULT '' CHECK (to_status IN ('', 'pending', 'done', 'returning', 'returned'));
ALTER TABLE wallet_transfers ADD COLUMN to_hash TEXT NOT NULL DEFAULT '' CHECK (char_length(to_hash) <= 100);
