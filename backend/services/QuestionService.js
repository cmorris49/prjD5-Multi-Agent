// Validates and coordinates owner-scoped saved-question CRUD operations.
import { HttpError } from "../errors/HttpError.js";

export class QuestionService {
    constructor(questionRepository) {
        this.questionRepository = questionRepository;
    }

    list(userId) {
        return this.questionRepository.findAllByUserId(userId);
    }

    async get(idValue, userId) {
        const id = this.#parseId(idValue);
        const question = await this.questionRepository.findByIdForUser(
            id,
            userId
        );

        if (!question) {
            throw new HttpError(404, "QUESTION_NOT_FOUND");
        }

        return question;
    }

    create(userId, body) {
        const values = this.#validateBody(body, true);

        return this.questionRepository.create(userId, values);
    }

    async update(idValue, userId, body) {
        const id = this.#parseId(idValue);
        const values = this.#validateBody(body, false);
        const question = await this.questionRepository.update(
            id,
            userId,
            values
        );

        if (!question) {
            throw new HttpError(404, "QUESTION_NOT_FOUND");
        }

        return question;
    }

    async delete(idValue, userId) {
        const id = this.#parseId(idValue);
        const deleted = await this.questionRepository.delete(id, userId);

        if (!deleted) {
            throw new HttpError(404, "QUESTION_NOT_FOUND");
        }

        return id;
    }

    #parseId(value) {
        const id = Number(value);

        if (!Number.isSafeInteger(id) || id <= 0) {
            throw new HttpError(400, "INVALID_QUESTION_ID");
        }

        return id;
    }

    #validateBody(body, requireAll) {
        if (!body || typeof body !== "object" || Array.isArray(body)) {
            throw new HttpError(400, "INVALID_QUESTION");
        }

        const allowedKeys = new Set(["title", "prompt"]);

        if (Object.keys(body).some(key => !allowedKeys.has(key))) {
            throw new HttpError(400, "INVALID_QUESTION");
        }

        const title = this.#optionalText(body, "title", 120);
        const prompt = this.#optionalText(body, "prompt", 2000);

        if ((requireAll && (title === undefined || prompt === undefined)) ||
            (!requireAll && title === undefined && prompt === undefined)) {
            throw new HttpError(400, "INVALID_QUESTION");
        }

        return { title, prompt };
    }

    #optionalText(body, key, maximumLength) {
        if (!Object.hasOwn(body, key)) {
            return undefined;
        }

        const value = typeof body[key] === "string"
            ? body[key].trim()
            : "";

        if (!value || value.length > maximumLength) {
            throw new HttpError(400, "INVALID_QUESTION");
        }

        return value;
    }
}
