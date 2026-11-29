-- Run this migration once on an existing deployment created with init.sql.
ALTER TABLE api_usage
    ADD COLUMN provider_requests INT UNSIGNED NOT NULL DEFAULT 0
        AFTER duration_ms,
    ADD COLUMN input_tokens BIGINT UNSIGNED NOT NULL DEFAULT 0
        AFTER provider_requests,
    ADD COLUMN output_tokens BIGINT UNSIGNED NOT NULL DEFAULT 0
        AFTER input_tokens,
    ADD COLUMN total_tokens BIGINT UNSIGNED NOT NULL DEFAULT 0
        AFTER output_tokens;
