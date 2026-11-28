import test from "node:test";
import assert from "node:assert/strict";
import { AgentDebugController } from "../controllers/AgentDebugController.js";
import { HttpError } from "../errors/HttpError.js";
import { AgentDebugLog } from "../services/AgentDebugLog.js";
import { AgentCatalog } from "../services/agents.js";
import { CollaborationService } from "../services/CollaborationService.js";
import { ConsensusService } from "../services/consensus.js";
import { CollaborationOrchestrator } from "../services/orchestrator.js";
import { ProviderService } from "../services/providerService.js";
import { ProviderError } from "../services/providers/baseProvider.js";
import { AuthorizationService } from "../services/auth/AuthorizationService.js";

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

test("malformed votes are retried once and logged without prompt content", async () => {
    const catalog = new AgentCatalog();
    const debug = new AgentDebugLog();
    const voteAttempts = new Map();
    const providers = Object.fromEntries(catalog.getAll().map(agent => [
        agent.resultKey,
        {
            async generate(prompt) {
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
        new ConsensusService(),
        debug
    );

    const result = await orchestrator.run("private prompt", { includeHistory: true });

    assert.equal(result.consensusReached, true);
    assert.equal(result.votes.C1, 5);
    assert.equal(voteAttempts.get("skeptic"), 2);
    assert.equal(voteAttempts.get("pragmatist"), 2);
    const entries = debug.getEntries();
    assert(entries.some(entry => entry.agent === "skeptic" &&
        entry.phase === "vote" && entry.error === "INVALID_VOTE" && entry.attempt === 1));
    assert(entries.some(entry => entry.agent === "skeptic" &&
        entry.phase === "vote" && entry.status === "success" && entry.attempt === 2));
    assert(entries.some(entry => entry.agent === "pragmatist" &&
        entry.phase === "vote" && entry.error === "PROVIDER_INVALID_RESPONSE"));
    assert(entries.some(entry => entry.agent === "optimist" &&
        entry.phase === "runoff" && entry.status === "skipped"));
    assert(!JSON.stringify(entries).includes("private prompt"));
});

test("failed phases produce skipped statuses and invalid votes are not counted", async () => {
    const catalog = new AgentCatalog();
    const debug = new AgentDebugLog();
    const providers = Object.fromEntries(catalog.getAll().map(agent => [
        agent.resultKey,
        {
            async generate(prompt) {
                if (prompt.includes("Analyze each candidate") && agent.id === "skeptic") {
                    throw new Error("secret provider message");
                }
                if (prompt.includes("Choose the single candidate")) {
                    return agent.id === "optimist" ? "invalid" : '{"candidateId":"C1"}';
                }
                return `Answer ${agent.id}`;
            }
        }
    ]));
    const orchestrator = new CollaborationOrchestrator(
        new ProviderService(providers, catalog), catalog, new ConsensusService(), debug
    );

    const result = await orchestrator.run("question", { includeHistory: true });
    assert.equal(result.status, "partial_failure");
    assert.equal(result.votes.C1, 3);
    assert.equal(result.discussionHistory.finalVotes.find(
        vote => vote.id === "optimist"
    ).candidateId, null);
    const entries = debug.getEntries();
    assert(entries.some(entry => entry.agent === "skeptic" &&
        entry.phase === "analysis" && entry.status === "failed"));
    assert(entries.some(entry => entry.agent === "skeptic" &&
        entry.phase === "discussion" && entry.status === "skipped"));
    assert.equal(entries.filter(entry => entry.agent === "optimist" &&
        entry.phase === "vote" && entry.error === "INVALID_VOTE").length, 2);
    assert(!JSON.stringify(entries).includes("secret provider message"));
});

test("runoff votes must name a finalist and failures mark the run partial", async () => {
    const catalog = new AgentCatalog();
    const debug = new AgentDebugLog();
    const firstVotes = ["C1", "C1", "C2", "C2", "C3"];
    const providers = Object.fromEntries(catalog.getAll().map((agent, index) => [
        agent.resultKey,
        {
            async generate(prompt) {
                if (prompt.includes("No candidate won a majority")) {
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
        new ProviderService(providers, catalog), catalog, new ConsensusService(), debug
    );

    const result = await orchestrator.run("question", { includeHistory: true });
    assert.equal(result.runoff, true);
    assert.equal(result.status, "partial_failure");
    assert.equal(result.votes.C1, 4);
    assert.equal(result.discussionHistory.runoffVotes[0].candidateId, null);
    assert.equal(debug.getEntries().filter(entry => entry.agent === "optimist" &&
        entry.phase === "runoff" && entry.error === "INVALID_VOTE").length, 2);
});

test("single-agent requests log unused agents and phases as skipped", async () => {
    const catalog = new AgentCatalog();
    const log = new AgentDebugLog();
    const providers = Object.fromEntries(catalog.getAll().map(agent => [
        agent.resultKey,
        { async generate() { return `Answer ${agent.id}`; } }
    ]));
    const service = new CollaborationService(
        new ProviderService(providers, catalog), catalog, log
    );
    const result = await service.ask("question", {
        mode: "single", agentId: "skeptic"
    });

    assert.equal(result.status, "success");
    const entries = log.getEntries();
    assert(entries.some(entry => entry.agent === "skeptic" &&
        entry.phase === "initial" && entry.status === "success"));
    assert(entries.some(entry => entry.agent === "optimist" &&
        entry.phase === "initial" && entry.status === "skipped"));
    assert(entries.some(entry => entry.agent === "skeptic" &&
        entry.phase === "vote" && entry.status === "skipped"));
});

test("debug log access is restricted to administrators and entries are bounded", async () => {
    const log = new AgentDebugLog(1);
    const agent = { id: "optimist", provider: "openai" };
    log.record("run", agent, "initial", "started");
    log.record("run", agent, "initial", "success");
    const auth = new AuthorizationService();
    const admin = new AgentDebugController(
        { async authenticate() { return { role: "administrator" }; } }, auth, log
    );
    const user = new AgentDebugController(
        { async authenticate() { return { role: "user" }; } }, auth, log
    );
    const anonymous = new AgentDebugController(
        { async authenticate() { throw new HttpError(401, "UNAUTHORIZED"); } }, auth, log
    );

    const response = await admin.getLogs({});
    assert.equal(response.body.entries.length, 1);
    assert.equal(response.body.entries[0].status, "success");
    assert.equal(response.headers["Cache-Control"], "no-store");
    await assert.rejects(user.getLogs({}), error => error.status === 403);
    await assert.rejects(anonymous.getLogs({}), error => error.status === 401);
});
