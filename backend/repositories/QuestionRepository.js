// Provides owner-scoped CRUD operations for saved questions.
export class QuestionRepository {
    constructor(database) {
        this.database = database;
    }

    async findAllByUserId(userId) {
        const [rows] = await this.database.execute(
            `SELECT
                id,
                title,
                prompt,
                created_at AS createdAt,
                updated_at AS updatedAt
             FROM saved_questions
             WHERE user_id = ?
             ORDER BY updated_at DESC, id DESC`,
            [userId]
        );

        return rows;
    }

    async findByIdForUser(id, userId) {
        const [rows] = await this.database.execute(
            `SELECT
                id,
                title,
                prompt,
                created_at AS createdAt,
                updated_at AS updatedAt
             FROM saved_questions
             WHERE id = ? AND user_id = ?
             LIMIT 1`,
            [id, userId]
        );

        return rows[0] ?? null;
    }

    async create(userId, { title, prompt }) {
        const [result] = await this.database.execute(
            `INSERT INTO saved_questions (user_id, title, prompt)
             VALUES (?, ?, ?)`,
            [userId, title, prompt]
        );

        return this.findByIdForUser(result.insertId, userId);
    }

    async update(id, userId, { title, prompt }) {
        const [result] = await this.database.execute(
            `UPDATE saved_questions
             SET
                title = COALESCE(?, title),
                prompt = COALESCE(?, prompt)
             WHERE id = ? AND user_id = ?`,
            [title ?? null, prompt ?? null, id, userId]
        );

        return result.affectedRows > 0
            ? this.findByIdForUser(id, userId)
            : null;
    }

    async delete(id, userId) {
        const [result] = await this.database.execute(
            `DELETE FROM saved_questions
             WHERE id = ? AND user_id = ?`,
            [id, userId]
        );

        return result.affectedRows > 0;
    }
}
