DROP TRIGGER wallets_no_key_change ON wallets;
CREATE TRIGGER wallets_no_key_change BEFORE UPDATE OF user_id, address ON wallets
    FOR EACH ROW EXECUTE FUNCTION keep_wallet_data();
