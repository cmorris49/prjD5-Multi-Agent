import test from "node:test";
import assert from "node:assert/strict";
import { AgentCatalog } from "../services/agents.js";
import { ConsensusService } from "../services/consensus.js";
import { CollaborationOrchestrator } from "../services/orchestrator.js";
import { ProviderService } from "../services/providerService.js";
import { ProviderError } from "../services/providers/baseProvider.js";

test("votes must contain exactly one valid structured candidate", () => {
    const service = new ConsensusService();
    const candidates = [{ id: "C1" }, { id: "C2" }];

    assert.equal(service.parseVote(' { "candidateId" : "C1" } ', candidates), "C1");
    for (const invalid of [
        "C1", "C1 is better than C2", '{"candidateId":"C3"}',
        '{"candidateId":"C1","candidateId":"C2"}',
        '{"candidateId":"C1","reason":"C2"}', '{"candidateId":null}',
        '```json\n{"candidateId":"C1"}\n```'
    ]) {
        assert.equal(service.parseVote(invalid, candidates), null, invalid);
    }
});

test("malformed votes are retried once", async () => {
    const catalog = new AgentCatalog();
    const voteAttempts = new Map();
    const providers = Object.fromEntries(catalog.getAll().map(agent => [
        agent.resultKey,
        {
            async generate(prompt) {
                if (prompt.startsWith("You are the Reviewer")) {
                    return '{"classification":"uncertain","explanation":"Not enough evidence."}';
                }
                if (prompt.includes("Choose the single candidate")) {
                    const attempts = (voteAttempts.get(agent.id) ?? 0) + 1;
                    voteAttempts.set(agent.id, attempts);
                    if (agent.id === "pragmatist" && attempts === 1) {
                        throw new ProviderError("PROVIDER_INVALID_RESPONSE", "No text.");
                    }
                    return agent.id === "skeptic" && attempts === 1
                        ? "C1 is better than C2"
                        : '{"candidateId":"C1"}';
                }
                return prompt.includes("User question:")
                    ? `Initial ${agent.id}`
                    : `Analysis ${agent.id}`;
            }
        }
    ]));
    const orchestrator = new CollaborationOrchestrator(
        new ProviderService(providers, catalog),
        catalog,
        new ConsensusService()
    );

    const result = await orchestrator.run("private prompt", { includeHistory: true });

    assert.equal(result.consensusReached, true);
    assert.equal(result.status, "success");
    assert.equal(result.votes.C1, 5);
    assert.equal(voteAttempts.get("skeptic"), 2);
    assert.equal(voteAttempts.get("pragmatist"), 2);
});

test("failed phases and invalid votes produce a partial result", async () => {
    const catalog = new AgentCatalog();
    let voteAttempts = 0;
    const providers = Object.fromEntries(catalog.getAll().map(agent => [
        agent.resultKey,
        {
            async generate(prompt) {
                if (prompt.startsWith("You are the Reviewer")) {
                    return '{"classification":"uncertain","explanation":"Not enough evidence."}';
                }
                if (prompt.includes("Analyze each candidate") && agent.id === "skeptic") {
                    throw new Error("secret provider message");
                }
                if (prompt.includes("Choose the single candidate")) {
                    if (agent.id === "optimist") {
                        voteAttempts += 1;
                    }
                    return agent.id === "optimist" ? "invalid" : '{"candidateId":"C1"}';
                }
                return `Answer ${agent.id}`;
            }
        }
    ]));
    const orchestrator = new CollaborationOrchestrator(
        new ProviderService(providers, catalog), catalog, new ConsensusService()
    );

    const result = await orchestrator.run("question", { includeHistory: true });
    assert.equal(result.status, "partial_failure");
    assert.equal(result.votes.C1, 3);
    assert.equal(result.discussionHistory.finalVotes.find(
        vote => vote.id === "optimist"
    ).candidateId, null);
    assert.equal(voteAttempts, 2);
});

test("runoff votes must name a finalist and failures mark the run partial", async () => {
    const catalog = new AgentCatalog();
    let runoffAttempts = 0;
    const firstVotes = ["C1", "C1", "C2", "C2", "C3"];
    const providers = Object.fromEntries(catalog.getAll().map((agent, index) => [
        agent.resultKey,
        {
            async generate(prompt) {
                if (prompt.startsWith("You are the Reviewer")) {
                    return '{"classification":"uncertain","explanation":"Not enough evidence."}';
                }
                if (prompt.includes("No candidate won a majority")) {
                    if (index === 0) {
                        runoffAttempts += 1;
                    }
                    return index === 0
                        ? '{"candidateId":"C3"}'
                        : '{"candidateId":"C1"}';
                }
                if (prompt.includes("Choose the single candidate")) {
                    return JSON.stringify({ candidateId: firstVotes[index] });
                }
                return `Answer ${agent.id}`;
            }
        }
    ]));
    const orchestrator = new CollaborationOrchestrator(
        new ProviderService(providers, catalog), catalog, new ConsensusService()
    );

    const result = await orchestrator.run("question", { includeHistory: true });
    assert.equal(result.runoff, true);
    assert.equal(result.status, "partial_failure");
    assert.equal(result.votes.C1, 4);
    assert.equal(result.discussionHistory.runoffVotes[0].candidateId, null);
    assert.equal(runoffAttempts, 2);
});
