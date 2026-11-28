// Coordinates provider responses, agent roles, orchestration, and consensus generation.
import { ConsensusService } from "./consensus.js";
import { CollaborationOrchestrator } from "./orchestrator.js";
import { AgentDebugLog } from "./AgentDebugLog.js";

export class CollaborationService {
    constructor(providerService, agentCatalog, debugLog = new AgentDebugLog()) {
        this.providerService = providerService;
        this.agentCatalog = agentCatalog;
        this.consensusService = new ConsensusService();
        this.orchestrator = new CollaborationOrchestrator(
            providerService,
            agentCatalog,
            this.consensusService,
            debugLog
        );
        this.debugLog = debugLog;
    }

    async ask(prompt, { mode = "consensus", agentId, includeHistory = false } = {}) {
        if (mode === "single") {
            return this.#askSingle(prompt, agentId);
        }

        return this.orchestrator.run(prompt, { includeHistory });
    }

    async #askSingle(prompt, agentId) {
        const agent = this.agentCatalog.getAll().find(
            item => item.id === agentId
        );

        if (!agent) {
            throw new Error("A valid agent is required for single-agent mode.");
        }

        const runId = this.debugLog.startRun();
        for (const item of this.agentCatalog.getAll()) {
            if (item.id !== agent.id) {
                this.debugLog.record(runId, item, "initial", "skipped");
            }
            for (const phase of ["analysis", "discussion", "vote", "runoff"]) {
                this.debugLog.record(runId, item, phase, "skipped");
            }
        }
        this.debugLog.record(runId, agent, "initial", "started");
        try {
            const answer = await this.providerService.askAgent(
                agent,
                this.agentCatalog.createPrompt(agent.resultKey, prompt)
            );

            this.debugLog.record(runId, agent, "initial", "success");
            return {
                mode: "single",
                status: "success",
                answer,
                agents: [{
                    id: agent.id,
                    provider: agent.provider,
                    status: "success",
                    answer
                }]
            };
        } catch (error) {
            const errorCode = this.providerService.describeFailure(
                agent.resultKey,
                error
            );
            this.debugLog.record(runId, agent, "initial", "failed", errorCode);

            return {
                mode: "single",
                status: "failed",
                agents: [{
                    id: agent.id,
                    provider: agent.provider,
                    status: "failed",
                    error: errorCode
                }]
            };
        }
    }
}
