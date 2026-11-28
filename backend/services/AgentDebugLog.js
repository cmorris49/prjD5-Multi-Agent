import { randomUUID } from "node:crypto";

export class AgentDebugLog {
    constructor(maxEntries = 2000) {
        this.maxEntries = maxEntries;
        this.entries = [];
    }

    startRun() {
        return randomUUID();
    }

    record(runId, agent, phase, status, error = null, attempt = null) {
        this.entries.push({
            runId,
            timestamp: new Date().toISOString(),
            agent: agent.id,
            provider: agent.provider,
            phase,
            status,
            error,
            attempt
        });

        if (this.entries.length > this.maxEntries) {
            this.entries.splice(0, this.entries.length - this.maxEntries);
        }
    }

    getEntries() {
        return this.entries.slice().reverse();
    }
}
