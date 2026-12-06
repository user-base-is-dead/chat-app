ALTER TABLE wallet_transfers DROP CONSTRAINT IF EXISTS wallet_transfers_memo_check;
ALTER TABLE wallet_transfers ADD CONSTRAINT wallet_transfers_memo_check CHECK (char_length(memo) <= 200);
