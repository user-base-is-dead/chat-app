ALTER TABLE wallet_transfers ADD COLUMN type TEXT NOT NULL DEFAULT 'transfer' CHECK (type IN ('transfer', 'approve', 'swap'));
ALTER TABLE wallet_transfers ADD COLUMN to_asset TEXT NOT NULL DEFAULT '';
ALTER TABLE wallet_transfers ADD COLUMN to_amount TEXT NOT NULL DEFAULT '0';
