CREATE TABLE wallet_history_sync (
    wallet_id BIGINT NOT NULL REFERENCES wallets(id),
    chain_id INTEGER NOT NULL,
    stream TEXT NOT NULL,
    cursor TEXT NOT NULL,
    PRIMARY KEY (wallet_id, chain_id, stream)
);
