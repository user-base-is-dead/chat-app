ALTER TABLE wallet_transfers ADD COLUMN fee_asset TEXT NOT NULL DEFAULT 'USDT';
CREATE INDEX wallet_transfers_hash ON wallet_transfers (wallet_id, hash);
