import test from "node:test";
import assert from "node:assert/strict";
import { QuestionController } from "../controllers/QuestionController.js";
import { QuestionService } from "../services/QuestionService.js";
import { UsageService } from "../services/UsageService.js";

class InMemoryQuestionRepository {
    constructor() {
        this.questions = new Map();
        this.nextId = 1;
    }

    async findAllByUserId(userId) {
        return [...this.questions.values()].filter(item =>
            item.userId === userId
        );
    }

    async findByIdForUser(id, userId) {
        const question = this.questions.get(id);

        return question?.userId === userId ? question : null;
    }

    async create(userId, values) {
        const question = { id: this.nextId++, userId, ...values };
        this.questions.set(question.id, question);

        return question;
    }

    async update(id, userId, values) {
        const question = await this.findByIdForUser(id, userId);

        if (!question) {
            return null;
        }

        for (const [key, value] of Object.entries(values)) {
            if (value !== undefined) {
                question[key] = value;
            }
        }
        return question;
    }

    async delete(id, userId) {
        const question = await this.findByIdForUser(id, userId);

        return question ? this.questions.delete(id) : false;
    }
}

test("saved-question service provides owner-scoped CRUD", async () => {
    const service = new QuestionService(new InMemoryQuestionRepository());
    const created = await service.create(7, {
        title: "Architecture",
        prompt: "Compare these architectures."
    });

    assert.equal((await service.list(7)).length, 1);
    assert.equal((await service.list(8)).length, 0);
    assert.equal((await service.get(created.id, 7)).title, "Architecture");
    await assert.rejects(
        () => service.get(created.id, 8),
        error => error.status === 404 && error.code === "QUESTION_NOT_FOUND"
    );

    const updated = await service.update(created.id, 7, {
        title: "Updated architecture"
    });
    assert.equal(updated.title, "Updated architecture");
    assert.equal(updated.prompt, "Compare these architectures.");

    assert.equal(await service.delete(created.id, 7), created.id);
    assert.equal((await service.list(7)).length, 0);
});

test("saved-question validation rejects mass assignment and empty updates", async () => {
    const service = new QuestionService(new InMemoryQuestionRepository());

    assert.throws(
        () => service.create(1, {
            title: "Question",
            prompt: "Prompt",
            userId: 999
        }),
        error => error.status === 400 && error.code === "INVALID_QUESTION"
    );
    await assert.rejects(
        () => service.update(1, 1, {}),
        error => error.status === 400 && error.code === "INVALID_QUESTION"
    );
});

test("question controller records normalized endpoint usage", async () => {
    const records = [];
    const service = new QuestionService(new InMemoryQuestionRepository());
    const controller = new QuestionController(
        { async authenticate() { return { id: 4 }; } },
        service,
        {
            async recordAndGetSummary(record) {
                records.push(record);
                return { totalRequests: records.length };
            }
        }
    );

    const created = await controller.create({}, {
        title: "Saved",
        prompt: "A saved prompt"
    });
    const id = created.body.question.id;
    await controller.get({}, id);
    await controller.update({}, id, { title: "Renamed" });
    await controller.delete({}, id);

    assert.deepEqual(records.map(record => [
        record.httpMethod,
        record.endpoint
    ]), [
        ["POST", "/api/v1/questions"],
        ["GET", "/api/v1/questions/{id}"],
        ["PATCH", "/api/v1/questions/{id}"],
        ["DELETE", "/api/v1/questions/{id}"]
    ]);
    assert.equal(created.status, 201);
    assert.equal(created.body.usage.totalRequests, 1);
});

test("usage service warns at 20 calls and continues afterward", async () => {
    let totalRequests = 19;
    const repository = {
        async record() {
            totalRequests += 1;
        },
        async findUserTotals() {
            return {
                totalRequests,
                providerRequests: 0,
                inputTokens: 0,
                outputTokens: 0,
                totalTokens: 0
            };
        }
    };
    const service = new UsageService(repository);
    const twentieth = await service.recordAndGetSummary({ userId: 1 });
    const twentyFirst = await service.recordAndGetSummary({ userId: 1 });

    assert.equal(twentieth.freeAllowanceExhausted, true);
    assert.equal(twentieth.exceededFreeAllowance, false);
    assert.equal(twentieth.warningCode, "FREE_ALLOWANCE_EXHAUSTED");
    assert.equal(twentyFirst.totalRequests, 21);
    assert.equal(twentyFirst.exceededFreeAllowance, true);
    assert.equal(twentyFirst.freeCallsRemaining, 0);
});
