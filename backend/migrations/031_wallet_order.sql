CREATE TABLE wallet_orders (
    user_id BIGINT PRIMARY KEY REFERENCES users(id),
    ids JSONB NOT NULL,
    revision BIGINT NOT NULL DEFAULT 1
);
