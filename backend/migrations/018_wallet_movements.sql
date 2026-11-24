CREATE TABLE wallet_movements (
    id BIGINT PRIMARY KEY,
    wallet_id BIGINT NOT NULL REFERENCES wallets (id),
    chain_id INTEGER NOT NULL,
    direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
    hash TEXT NOT NULL CHECK (hash ~ '^0x[0-9a-f]{64}$'),
    log_index BIGINT NOT NULL,
    asset TEXT NOT NULL,
    peer TEXT NOT NULL,
    amount TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    UNIQUE (wallet_id, hash, log_index, direction)
);

CREATE INDEX wallet_movements_list ON wallet_movements (wallet_id, chain_id, created_at DESC);

CREATE TABLE wallet_scans (
    chain_id INTEGER PRIMARY KEY,
    block BIGINT NOT NULL
);
