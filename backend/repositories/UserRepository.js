// Provides database operations for creating, finding, and listing user accounts.
export class UserRepository {
    constructor(database) {
        this.database = database;
    }

    async findByEmail(email) {
        const [rows] = await this.database.execute(
            `SELECT
                id,
                email,
                password_hash AS passwordHash,
                role,
                created_at AS createdAt
             FROM users
             WHERE email = ?
             LIMIT 1`,
            [email]
        );

        return rows[0] ?? null;
    }

    async findPublicById(id) {
        const [rows] = await this.database.execute(
            `SELECT
                id,
                email,
                role,
                created_at AS createdAt
             FROM users
             WHERE id = ?
             LIMIT 1`,
            [id]
        );

        return rows[0] ?? null;
    }

    async create({ email, passwordHash, role }) {
        const [result] = await this.database.execute(
            `INSERT INTO users (email, password_hash, role)
             VALUES (?, ?, ?)`,
            [email, passwordHash, role]
        );

        return this.findPublicById(result.insertId);
    }

    async findAllPublic() {
        const [rows] = await this.database.execute(
            `SELECT
                users.id,
                users.email,
                users.role,
                users.created_at AS createdAt,
                COUNT(api_usage.id) AS apiRequests,
                COALESCE(SUM(api_usage.provider_requests), 0)
                    AS providerRequests,
                COALESCE(SUM(api_usage.input_tokens), 0)
                    AS inputTokens,
                COALESCE(SUM(api_usage.output_tokens), 0)
                    AS outputTokens,
                COALESCE(SUM(api_usage.total_tokens), 0)
                    AS totalTokens
             FROM users
             LEFT JOIN api_usage
                ON api_usage.user_id = users.id
             GROUP BY
                users.id,
                users.email,
                users.role,
                users.created_at
             ORDER BY users.id ASC`
        );

        return rows.map(user => ({
            ...user,
            apiRequests: Number(user.apiRequests),
            providerRequests: Number(user.providerRequests),
            inputTokens: Number(user.inputTokens),
            outputTokens: Number(user.outputTokens),
            totalTokens: Number(user.totalTokens)
        }));
    }
}
