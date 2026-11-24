CREATE TABLE wallet_keyrings (
    user_id BIGINT PRIMARY KEY REFERENCES users (id),
    kdf JSONB NOT NULL,
    locked_key TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE wallets (
    id BIGINT PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users (id),
    name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
    note TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 200),
    address TEXT NOT NULL CHECK (address ~ '^0x[0-9a-fA-F]{40}$'),
    locked_phrase TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX wallets_user_address ON wallets (user_id, lower(address));

CREATE TABLE wallet_transfers (
    id BIGINT PRIMARY KEY,
    wallet_id BIGINT NOT NULL REFERENCES wallets (id),
    chain_id INTEGER NOT NULL,
    hash TEXT NOT NULL CHECK (hash ~ '^0x[0-9a-f]{64}$'),
    asset TEXT NOT NULL,
    recipient TEXT NOT NULL,
    amount TEXT NOT NULL,
    nonce BIGINT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'failed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (wallet_id, hash)
);

CREATE INDEX wallet_transfers_list ON wallet_transfers (wallet_id, id DESC);

CREATE FUNCTION keep_wallet_data() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'wallet data is permanent';
END
$$;

CREATE TRIGGER wallets_no_delete BEFORE DELETE ON wallets
    FOR EACH ROW EXECUTE FUNCTION keep_wallet_data();

CREATE TRIGGER wallets_no_key_change BEFORE UPDATE OF user_id, address, locked_phrase ON wallets
    FOR EACH ROW EXECUTE FUNCTION keep_wallet_data();

CREATE TRIGGER wallet_keyrings_no_delete BEFORE DELETE ON wallet_keyrings
    FOR EACH ROW EXECUTE FUNCTION keep_wallet_data();
