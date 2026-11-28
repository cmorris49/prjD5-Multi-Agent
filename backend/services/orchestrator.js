// Runs the multi-agent response and voting workflow through its collaboration phases.
import { AgentDebugLog } from "./AgentDebugLog.js";
import { ProviderError } from "./providers/baseProvider.js";

export class CollaborationOrchestrator {
    constructor(
        providerService,
        agentCatalog,
        consensusService,
        debugLog = new AgentDebugLog()
    ) {
        this.providerService = providerService;
        this.agentCatalog = agentCatalog;
        this.consensusService = consensusService;
        this.debugLog = debugLog;
    }

    async run(prompt, { includeHistory = false } = {}) {
        const catalog = this.agentCatalog.getAll();
        const runId = this.debugLog.startRun();
        const initialResults = await this.providerService.askAll(
            prompt,
            (key, status, error) => {
                const agent = catalog.find(item => item.resultKey === key);
                if (agent) {
                    this.debugLog.record(runId, agent, "initial", status, error);
                }
            }
        );
        const agents = catalog.map(agent => {
            const result = initialResults[agent.resultKey];

            return result?.answer
                ? {
                    id: agent.id,
                    provider: agent.provider,
                    status: "success",
                    answer: result.answer
                }
                : {
                    id: agent.id,
                    provider: agent.provider,
                    status: "failed",
                    error: result?.error ?? "PROVIDER_FAILED"
                };
        });
        const candidates = this.consensusService.createCandidates(agents);
        const successfulInitialAgents = agents.filter(
            agent => agent.status === "success"
        );
        const initialResponses = agents.map(agent => ({
            id: agent.id,
            status: agent.status,
            answer: agent.answer ?? null
        }));
        const history = {
            initialResponses,
            specializedAnalyses: [],
            discussion: [],
            finalVotes: []
        };
        const noConsensus = this.consensusService.tally(candidates, [], {
            voterCount: 0
        });

        if (successfulInitialAgents.length < 3) {
            this.#skipPhases(
                runId, catalog, ["analysis", "discussion", "vote", "runoff"]
            );
            return this.#result({
                agents,
                candidates,
                consensus: noConsensus,
                history,
                includeHistory,
                status: successfulInitialAgents.length === 0
                    ? "failed"
                    : "partial_failure"
            });
        }

        const initialAgents = catalog.filter(agent =>
            candidates.some(candidate => candidate.agentIds.includes(agent.id))
        );
        const analysisContext = this.#formatCandidates(prompt, candidates);
        const analyses = await this.#runPhase(
            initialAgents,
            "analysis",
            analysisContext,
            runId,
            catalog
        );
        history.specializedAnalyses = analyses.map(item => ({
            id: item.agent.id,
            response: item.response
        }));

        if (analyses.length < 3) {
            this.#skipPhases(runId, catalog, ["discussion", "vote", "runoff"]);
            return this.#result({
                agents,
                candidates,
                consensus: noConsensus,
                history,
                includeHistory,
                status: "partial_failure"
            });
        }

        const discussionContext = [
            analysisContext,
            "Specialized analyses:",
            ...analyses.map(item =>
                `${item.agent.id}: ${item.response}`
            )
        ].join("\n\n");
        const discussions = await this.#runPhase(
            analyses.map(item => item.agent),
            "discussion",
            discussionContext,
            runId,
            catalog
        );
        history.discussion = discussions.map(item => ({
            id: item.agent.id,
            response: item.response
        }));

        if (discussions.length < 3) {
            this.#skipPhases(runId, catalog, ["vote", "runoff"]);
            return this.#result({
                agents,
                candidates,
                consensus: noConsensus,
                history,
                includeHistory,
                status: "partial_failure"
            });
        }

        const voteContext = [
            discussionContext,
            "Discussion responses:",
            ...discussions.map(item =>
                `${item.agent.id}: ${item.response}`
            ),
            "Available candidates:",
            ...candidates.map(candidate =>
                `${candidate.id}: ${candidate.answer}`
            )
        ].join("\n\n");
        const voteResponses = await this.#runPhase(
            discussions.map(item => item.agent),
            "vote",
            voteContext,
            runId,
            catalog,
            candidates
        );
        const voteByAgent = new Map(
            voteResponses.map(item => [
                item.agent.id,
                this.consensusService.parseVote(item.response, candidates)
            ])
        );
        const votes = discussions.map(item =>
            voteByAgent.get(item.agent.id) ?? null
        );
        const voterCount = discussions.length;
        let consensus = this.consensusService.tally(candidates, votes, {
            voterCount
        });
        history.finalVotes = discussions.map(item => ({
            id: item.agent.id,
            candidateId: voteByAgent.get(item.agent.id) ?? null
        }));

        // No majority on the first ballot (e.g. 2-2-1 between answers that
        // all say the same thing): hold one runoff between the leaders.
        const finalists = consensus.consensusReached
            ? []
            : this.consensusService.runoffFinalists(
                candidates,
                consensus.votes
            );

        let runoffFailed = false;
        if (finalists.length > 0) {
            const runoffContext = [
                voteContext,
                "First-round vote counts:",
                ...Object.entries(consensus.votes).map(([id, count]) =>
                    `${id}: ${count}`
                ),
                "Runoff candidates (choose one of these only):",
                ...finalists.map(candidate =>
                    `${candidate.id}: ${candidate.answer}`
                )
            ].join("\n\n");
            const runoffResponses = await this.#runPhase(
                discussions.map(item => item.agent),
                "runoff",
                runoffContext,
                runId,
                catalog,
                finalists
            );
            const runoffByAgent = new Map(
                runoffResponses.map(item => [
                    item.agent.id,
                    this.consensusService.parseVote(item.response, finalists)
                ])
            );
            const runoffVotes = discussions.map(item =>
                runoffByAgent.get(item.agent.id) ?? null
            );
            runoffFailed = runoffVotes.some(vote => vote === null);
            consensus = {
                ...this.consensusService.tally(candidates, runoffVotes, {
                    voterCount
                }),
                runoff: true,
                firstRoundVotes: consensus.votes
            };
            history.runoffVotes = discussions.map(item => ({
                id: item.agent.id,
                candidateId: runoffByAgent.get(item.agent.id) ?? null
            }));
        } else {
            this.#skipPhases(runId, catalog, ["runoff"]);
        }

        return this.#result({
            agents,
            candidates,
            consensus,
            history,
            includeHistory,
            status: this.#hasFailures(
                agents,
                analyses,
                discussions,
                voteResponses
            ) || votes.some(vote => vote === null) || runoffFailed
                ? "partial_failure"
                : "success"
        });
    }

    async #runPhase(agents, phase, context, runId, catalog, candidates = null) {
        const participating = new Set(agents.map(agent => agent.id));
        for (const agent of catalog) {
            if (!participating.has(agent.id)) {
                this.debugLog.record(runId, agent, phase, "skipped");
            }
        }

        const results = await Promise.allSettled(
            agents.map(async agent => {
                const prompt = this.agentCatalog.createPhasePrompt(
                    agent, phase, context
                );
                const maxAttempts = candidates ? 2 : 1;
                for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
                    this.debugLog.record(runId, agent, phase, "started", null, attempt);
                    let response;
                    try {
                        const correction = "\n\nYour previous vote was invalid. " +
                            "Return only the required JSON object with one valid candidateId.";
                        response = await this.providerService.askAgent(agent,
                            attempt === 1 ? prompt : prompt + correction
                        );
                    } catch (error) {
                        const code = error instanceof ProviderError
                            ? error.code
                            : "PROVIDER_FAILED";
                        this.debugLog.record(
                            runId, agent, phase, "failed", code, attempt
                        );
                        if (candidates && code === "PROVIDER_INVALID_RESPONSE" &&
                            attempt < maxAttempts) {
                            continue;
                        }
                        throw error;
                    }

                    const validText = typeof response === "string" && response.trim();
                    const valid = validText && (!candidates ||
                        this.consensusService.parseVote(response, candidates) !== null);
                    if (valid) {
                        this.debugLog.record(runId, agent, phase, "success", null, attempt);
                        return { agent, response: response.trim() };
                    }

                    this.debugLog.record(
                        runId, agent, phase, "failed",
                        candidates ? "INVALID_VOTE" : "PROVIDER_INVALID_RESPONSE",
                        attempt
                    );
                }
                throw new Error("Invalid phase response.");
            })
        );

        return results.flatMap((result, index) => {
            if (result.status === "fulfilled" &&
                typeof result.value.response === "string" &&
                result.value.response.trim()) {
                return [{
                    ...result.value,
                    response: result.value.response.trim()
                }];
            }

            console.error(
                `${agents[index].resultKey} did not complete ${phase}.`
            );
            return [];
        });
    }

    #skipPhases(runId, agents, phases) {
        for (const phase of phases) {
            for (const agent of agents) {
                this.debugLog.record(runId, agent, phase, "skipped");
            }
        }
    }

    #formatCandidates(prompt, candidates) {
        return [
            `User question: ${prompt}`,
            "Initial candidate answers (authors are hidden so each answer is judged on its merits):",
            ...candidates.map(candidate =>
                `${candidate.id}: ${candidate.answer}`
            )
        ].join("\n\n");
    }

    #hasFailures(agents, analyses, discussions, votes) {
        return agents.some(agent => agent.status !== "success") ||
            analyses.length < agents.length ||
            discussions.length < analyses.length ||
            votes.length < discussions.length;
    }

    #result({
        agents,
        candidates,
        consensus,
        history,
        includeHistory,
        status
    }) {
        return {
            mode: "consensus",
            status,
            agents,
            candidates,
            ...consensus,
            ...(includeHistory ? { discussionHistory: history } : {})
        };
    }
}
