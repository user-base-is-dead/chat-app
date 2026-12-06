ALTER TABLE wallet_transfers ADD COLUMN route TEXT NOT NULL DEFAULT '' CHECK (route IN ('', 'across', 'lifi', 'thor'));
UPDATE wallet_transfers SET route = 'across' WHERE type = 'bridge';
