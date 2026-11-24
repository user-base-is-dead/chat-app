CREATE TABLE wallet_addresses (
    wallet_id BIGINT NOT NULL REFERENCES wallets (id),
    chain_id INTEGER NOT NULL,
    address TEXT NOT NULL CHECK (address ~ '^[0-9A-Za-z:_-]{20,100}$'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (wallet_id, chain_id)
);

CREATE TRIGGER wallet_addresses_permanent BEFORE UPDATE OR DELETE ON wallet_addresses
    FOR EACH ROW EXECUTE FUNCTION keep_wallet_data();

ALTER TABLE wallet_transfers DROP CONSTRAINT wallet_transfers_hash_check;
ALTER TABLE wallet_transfers ADD CONSTRAINT wallet_transfers_hash_check CHECK (hash ~ '^[0-9A-Za-z+/=_-]{40,100}$');
ALTER TABLE wallet_transfers ADD COLUMN memo TEXT NOT NULL DEFAULT '' CHECK (char_length(memo) <= 100);

ALTER TABLE wallet_movements DROP CONSTRAINT wallet_movements_hash_check;
ALTER TABLE wallet_movements ADD CONSTRAINT wallet_movements_hash_check CHECK (hash ~ '^[0-9A-Za-z+/=_-]{40,100}$');

CREATE TABLE wallet_tokens (
    wallet_id BIGINT NOT NULL REFERENCES wallets (id),
    chain_id INTEGER NOT NULL,
    contract TEXT NOT NULL CHECK (contract ~ '^0x[0-9a-f]{40}$'),
    found_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (wallet_id, chain_id, contract)
);
