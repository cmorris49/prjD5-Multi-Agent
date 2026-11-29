// Persists aggregated provider usage for authenticated collaboration requests.
export class UsageRepository {
    constructor(database) {
        this.database = database;
    }

    async record({
        userId,
        endpoint,
        statusCode,
        durationMs,
        providerRequests,
        inputTokens,
        outputTokens,
        totalTokens
    }) {
        await this.database.execute(
            `INSERT INTO api_usage (
                user_id,
                endpoint,
                status_code,
                duration_ms,
                provider_requests,
                input_tokens,
                output_tokens,
                total_tokens
             )
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                userId,
                endpoint,
                statusCode,
                durationMs,
                providerRequests,
                inputTokens,
                outputTokens,
                totalTokens
            ]
        );
    }
}
