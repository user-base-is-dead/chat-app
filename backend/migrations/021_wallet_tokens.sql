ALTER TABLE wallet_tokens DROP CONSTRAINT wallet_tokens_contract_check;
ALTER TABLE wallet_tokens ADD CONSTRAINT wallet_tokens_contract_check CHECK (contract ~ '^[0-9A-Za-z:_-]{20,100}$');

CREATE TABLE wallet_marks (
    wallet_id BIGINT NOT NULL REFERENCES wallets (id),
    asset TEXT NOT NULL CHECK (char_length(asset) BETWEEN 1 AND 120),
    mark TEXT NOT NULL CHECK (mark IN ('favourite', 'hidden')),
    PRIMARY KEY (wallet_id, asset)
);

CREATE TABLE wallet_contacts (
    id BIGINT PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users (id),
    name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
    kind TEXT NOT NULL,
    chain_id INTEGER NOT NULL,
    address TEXT NOT NULL CHECK (char_length(address) BETWEEN 2 AND 100),
    memo TEXT NOT NULL DEFAULT '' CHECK (char_length(memo) <= 100),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX wallet_contacts_user ON wallet_contacts (user_id);
