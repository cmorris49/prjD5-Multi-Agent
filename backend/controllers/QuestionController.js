// Handles versioned saved-question CRUD endpoints and usage accounting.
export class QuestionController {
    constructor(authenticationGuard, questionService, usageService) {
        this.authenticationGuard = authenticationGuard;
        this.questionService = questionService;
        this.usageService = usageService;
    }

    list(request) {
        return this.#handle(request, "GET", "/api/v1/questions", 200,
            async user => ({
                questions: await this.questionService.list(user.id)
            }));
    }

    get(request, id) {
        return this.#handle(request, "GET", "/api/v1/questions/{id}", 200,
            async user => ({
                question: await this.questionService.get(id, user.id)
            }));
    }

    create(request, body) {
        return this.#handle(request, "POST", "/api/v1/questions", 201,
            async user => ({
                question: await this.questionService.create(user.id, body)
            }));
    }

    update(request, id, body) {
        return this.#handle(request, "PATCH", "/api/v1/questions/{id}", 200,
            async user => ({
                question: await this.questionService.update(id, user.id, body)
            }));
    }

    delete(request, id) {
        return this.#handle(request, "DELETE", "/api/v1/questions/{id}", 200,
            async user => ({
                deleted: true,
                id: await this.questionService.delete(id, user.id)
            }));
    }

    async #handle(request, method, endpoint, successStatus, action) {
        const user = await this.authenticationGuard.authenticate(request);
        const startedAt = Date.now();
        let statusCode = 500;
        let body;

        try {
            body = await action(user);
            statusCode = successStatus;
        } catch (error) {
            statusCode = Number.isInteger(error?.status) ? error.status : 500;
            throw error;
        } finally {
            const usage = await this.usageService.recordAndGetSummary({
                userId: user.id,
                httpMethod: method,
                endpoint,
                statusCode,
                durationMs: Date.now() - startedAt,
                providerRequests: 0,
                inputTokens: 0,
                outputTokens: 0,
                totalTokens: 0
            });

            if (body) {
                body.usage = usage;
            }
        }

        return { status: statusCode, body };
    }
}
