ALTER TABLE wallet_transfers ADD COLUMN op_hash TEXT NOT NULL DEFAULT '' CHECK (op_hash = '' OR op_hash ~ '^0x[0-9a-f]{64}$');
ALTER TABLE wallet_transfers ADD COLUMN network_fee TEXT NOT NULL DEFAULT '0';
ALTER TABLE wallet_transfers ADD COLUMN service_fee TEXT NOT NULL DEFAULT '0';
