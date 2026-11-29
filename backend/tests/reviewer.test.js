import test from "node:test";
import assert from "node:assert/strict";
import { AgentCatalog } from "../services/agents.js";
import { CollaborationService } from "../services/CollaborationService.js";
import { ProviderService } from "../services/providerService.js";

function setup({
    answers,
    votes,
    reviewResponse,
    failReviewer = false,
    failedInitial = []
}) {
    const catalog = new AgentCatalog();
    const agents = catalog.getAll();
    const calls = [];
    const providers = Object.fromEntries(agents.map((agent, index) => [
        agent.resultKey,
        {
            async generate(prompt) {
                calls.push({ agent: agent.id, prompt });
                if (prompt.startsWith("You are the Reviewer")) {
                    if (failReviewer) {
                        throw new Error("Provider unavailable");
                    }
                    return reviewResponse;
                }
                if (prompt.includes("Choose the single candidate")) {
                    return JSON.stringify({ candidateId: votes[index] });
                }
                if (prompt.includes("No candidate won a majority")) {
                    return '{"candidateId":"C1"}';
                }
                if (prompt.includes("Analyze each candidate") ||
                    prompt.includes("Review the initial answers")) {
                    return `Analysis from ${agent.id}`;
                }
                if (failedInitial.includes(agent.id)) {
                    throw new Error("Initial answer unavailable");
                }
                return answers[index];
            }
        }
    ]));
    return {
        service: new CollaborationService(new ProviderService(providers, catalog), catalog),
        calls
    };
}

for (const example of [
    {
        name: "same substantive conclusion with split votes",
        answers: ["2", "It is 2", "The result is 2", "Two", "1 + 1 equals 2"],
        classification: "same_conclusion",
        explanation: "The answers agree on 2 but the votes are split between presentations."
    },
    {
        name: "fundamental disagreement despite a majority vote",
        answers: ["2", "It is 2", "The result is 2", "3", "The answer is 3"],
        classification: "fundamental_disagreement",
        explanation: "Three agents answered 2 and two answered 3, despite a majority vote."
    }
]) {
    test(`reviewer explains ${example.name}`, async () => {
        const votes = example.classification === "same_conclusion"
            ? ["C1", "C2", "C3", "C4", "C5"]
            : ["C1", "C1", "C1", "C4", "C5"];
        const { service, calls } = setup({
            answers: example.answers,
            votes,
            reviewResponse: JSON.stringify({
                classification: example.classification,
                explanation: example.explanation
            })
        });

        const result = await service.ask("What is 1 + 1?", { mode: "consensus" });
        assert.deepEqual(result.review, {
            status: "success",
            classification: example.classification,
            explanation: example.explanation
        });
        assert.equal(result.consensusReached, example.classification !== "same_conclusion");
        assert.equal(result.discussionHistory, undefined);
        const reviewCalls = calls.filter(call => call.prompt.startsWith("You are the Reviewer"));
        assert.equal(reviewCalls.length, 1);
        assert.equal(reviewCalls[0].agent, "optimist");
        assert(!reviewCalls[0].prompt.includes("You are the Optimist agent."));
        const context = JSON.parse(reviewCalls[0].prompt.split("<<< BEGIN DATA >>>\n\n")[1]
            .split("\n\n<<< END DATA >>>")[0]);
        assert.deepEqual(context.initialResponses.map(agent => agent.answer), example.answers);
        assert.deepEqual(context.firstRoundVotes.map(vote => vote.candidateId), votes);
    });
}

test("review sees runoff votes and does not change the vote outcome", async () => {
    const { service, calls } = setup({
        answers: ["A", "B", "C", "D", "E"],
        votes: ["C1", "C1", "C2", "C2", "C3"],
        reviewResponse: '{"classification":"uncertain","explanation":"The answers need context."}'
    });
    const result = await service.ask("Question");
    const prompt = calls.find(call => call.prompt.startsWith("You are the Reviewer")).prompt;
    const context = JSON.parse(prompt.split("<<< BEGIN DATA >>>\n\n")[1]
        .split("\n\n<<< END DATA >>>")[0]);

    assert.equal(result.runoff, true);
    assert.equal(result.winningCandidate, "C1");
    assert.deepEqual(context.runoffVotes.map(vote => vote.candidateId),
        ["C1", "C1", "C1", "C1", "C1"]);
    assert.equal(context.result.winningCandidate, "C1");
});

for (const reviewResponse of [
    "not json",
    '{"classification":"unknown","explanation":"No."}',
    '{"classification":"same_conclusion","explanation":""}'
]) {
    test(`invalid reviewer response is reported: ${reviewResponse}`, async () => {
        const { service } = setup({
            answers: ["A", "B", "C", "D", "E"],
            votes: ["C1", "C1", "C1", "C1", "C1"],
            reviewResponse
        });
        const result = await service.ask("Question");
        assert.equal(result.status, "partial_failure");
        assert.deepEqual(result.review, { status: "failed", error: "REVIEWER_FAILED" });
        assert.equal(result.winningCandidate, "C1");
    });
}

test("reviewer provider failure leaves the votes available", async () => {
    const { service } = setup({
        answers: ["A", "B", "C", "D", "E"],
        votes: ["C1", "C1", "C1", "C1", "C1"],
        failReviewer: true
    });
    const result = await service.ask("Question");
    assert.equal(result.status, "partial_failure");
    assert.equal(result.review.status, "failed");
    assert.equal(result.votes.C1, 5);
});

test("reviewer receives missing participation and cannot claim full agreement", async () => {
    const { service, calls } = setup({
        answers: ["A", "B", "C", "D", "E"],
        votes: ["C1", "C1", "C1", "C1", "C1"],
        failedInitial: ["skeptic"],
        reviewResponse: '{"classification":"same_conclusion","explanation":"All agree."}'
    });
    const result = await service.ask("Question");
    const prompt = calls.find(call => call.prompt.startsWith("You are the Reviewer")).prompt;
    const context = JSON.parse(prompt.split("<<< BEGIN DATA >>>\n\n")[1]
        .split("\n\n<<< END DATA >>>")[0]);

    assert.equal(result.review.status, "failed");
    assert.equal(context.initialResponses.find(agent => agent.id === "skeptic").status, "failed");
    assert.equal(context.firstRoundVotes.find(vote => vote.id === "skeptic").candidateId, null);
});

test("reviewer is not run if voting cannot start", async () => {
    const { service, calls } = setup({
        answers: ["A", "B", "C", "D", "E"],
        votes: [],
        failedInitial: ["skeptic", "logical_analyst", "pragmatist"]
    });
    const result = await service.ask("Question");
    assert.deepEqual(result.review, { status: "not_run" });
    assert.equal(result.status, "partial_failure");
    assert(!calls.some(call => call.prompt.startsWith("You are the Reviewer")));
});

test("single-agent mode does not call the reviewer", async () => {
    const { service, calls } = setup({
        answers: ["A", "B", "C", "D", "E"],
        votes: []
    });
    const result = await service.ask("Question", { mode: "single", agentId: "optimist" });
    assert.equal(result.answer, "A");
    assert.equal(calls.length, 1);
    assert(!calls[0].prompt.startsWith("You are the Reviewer"));
});
