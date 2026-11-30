import test from "node:test";
import assert from "node:assert/strict";
import { CollaborationController } from "../controllers/CollaborationController.js";
import { UserRepository } from "../repositories/UserRepository.js";
import { usageContext } from "../services/UsageContext.js";

test("usage context normalizes provider token formats", async () => {
    const usage = await usageContext.run(async currentUsage => {
        usageContext.recordProviderRequest();
        usageContext.recordProviderRequest();
        usageContext.recordTokenUsage({
            input_tokens: 10,
            output_tokens: 5,
            total_tokens: 15
        });
        usageContext.recordTokenUsage({
            promptTokenCount: 7,
            candidatesTokenCount: 3,
            totalTokenCount: 10
        });

        await Promise.resolve();
        return { ...currentUsage };
    });

    assert.deepEqual(usage, {
        providerRequests: 2,
        inputTokens: 17,
        outputTokens: 8,
        totalTokens: 25
    });
});

test("collaboration requests persist usage for the authenticated user", async () => {
    const records = [];
    const controller = new CollaborationController(
        {
            async authenticate() {
                return { id: 42 };
            }
        },
        {
            async ask() {
                usageContext.recordProviderRequest();
                usageContext.recordTokenUsage({
                    prompt_tokens: 12,
                    completion_tokens: 4,
                    total_tokens: 16
                });

                return { status: "success", answer: "Done" };
            }
        },
        {
            async recordAndGetSummary(usage) {
                records.push(usage);
                return {
                    totalRequests: 1,
                    freeCallLimit: 20,
                    freeCallsRemaining: 19,
                    freeAllowanceExhausted: false,
                    exceededFreeAllowance: false,
                    warningCode: null
                };
            }
        }
    );

    const response = await controller.ask({}, {
        prompt: "Test prompt",
        mode: "single",
        agent: "optimist"
    });

    assert.equal(response.status, 200);
    assert.equal(records.length, 1);
    assert.deepEqual(records[0], {
        userId: 42,
        httpMethod: "POST",
        endpoint: "/api/v1/collaborations",
        statusCode: 200,
        durationMs: records[0].durationMs,
        providerRequests: 1,
        inputTokens: 12,
        outputTokens: 4,
        totalTokens: 16
    });
    assert.ok(records[0].durationMs >= 0);
    assert.equal(response.body.usage.totalRequests, 1);
});

test("user listing converts aggregate usage values to numbers", async () => {
    let query = "";
    const repository = new UserRepository({
        async execute(sql) {
            query = sql;
            return [[{
                id: 1,
                email: "user@example.com",
                role: "user",
                createdAt: new Date("2026-01-01T00:00:00Z"),
                apiRequests: "2",
                providerRequests: "11",
                inputTokens: "150",
                outputTokens: "50",
                totalTokens: "200"
            }]];
        }
    });

    const [user] = await repository.findAllPublic();

    assert.match(query, /COUNT\(api_usage\.id\) AS apiRequests/);
    assert.equal(user.apiRequests, 2);
    assert.equal(user.providerRequests, 11);
    assert.equal(user.inputTokens, 150);
    assert.equal(user.outputTokens, 50);
    assert.equal(user.totalTokens, 200);
});
