CREATE TABLE wallet_access (
    user_id BIGINT PRIMARY KEY REFERENCES users(id),
    salt TEXT NOT NULL CHECK (salt ~ '^[0-9a-f]{32}$'),
    public_key TEXT NOT NULL CHECK (public_key ~ '^[0-9a-f]{64}$')
);
