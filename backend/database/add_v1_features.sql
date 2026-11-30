-- Run this migration once after add_api_usage_tokens.sql on an existing database.
ALTER TABLE api_usage
    ADD COLUMN http_method VARCHAR(10) NOT NULL DEFAULT 'POST'
        AFTER user_id,
    ADD KEY idx_api_usage_method_endpoint_created (
        http_method,
        endpoint,
        created_at
    );

CREATE TABLE saved_questions (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id BIGINT UNSIGNED NOT NULL,
    title VARCHAR(120) NOT NULL,
    prompt VARCHAR(2000) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_saved_questions_user_updated (user_id, updated_at),
    CONSTRAINT fk_saved_questions_user
        FOREIGN KEY (user_id)
        REFERENCES users (id)
        ON UPDATE CASCADE
        ON DELETE CASCADE
) ENGINE = InnoDB
  DEFAULT CHARACTER SET = utf8mb4
  COLLATE = utf8mb4_unicode_ci;
