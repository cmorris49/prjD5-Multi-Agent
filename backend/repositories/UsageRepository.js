// Persists aggregated provider usage for authenticated collaboration requests.
export class UsageRepository {
    constructor(database) {
        this.database = database;
    }

    async record({
        userId,
        httpMethod = "POST",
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
                http_method,
                endpoint,
                status_code,
                duration_ms,
                provider_requests,
                input_tokens,
                output_tokens,
                total_tokens
             )
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                userId,
                httpMethod,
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

    async findUserTotals(userId) {
        const [rows] = await this.database.execute(
            `SELECT
                COUNT(*) AS totalRequests,
                COALESCE(SUM(provider_requests), 0) AS providerRequests,
                COALESCE(SUM(input_tokens), 0) AS inputTokens,
                COALESCE(SUM(output_tokens), 0) AS outputTokens,
                COALESCE(SUM(total_tokens), 0) AS totalTokens
             FROM api_usage
             WHERE user_id = ?`,
            [userId]
        );

        return rows[0];
    }

    async findEndpointStatistics() {
        const [rows] = await this.database.execute(
            `SELECT
                http_method AS method,
                endpoint,
                COUNT(*) AS totalRequests,
                COALESCE(AVG(duration_ms), 0) AS averageDurationMs,
                COALESCE(SUM(total_tokens), 0) AS totalTokens
             FROM api_usage
             GROUP BY http_method, endpoint
             ORDER BY totalRequests DESC, http_method ASC, endpoint ASC`
        );

        return rows;
    }
}
