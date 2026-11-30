// Applies the free-call policy and exposes persisted usage summaries.
const DEFAULT_FREE_CALL_LIMIT = 20;

export class UsageService {
    constructor(
        usageRepository,
        freeCallLimit = DEFAULT_FREE_CALL_LIMIT
    ) {
        this.usageRepository = usageRepository;
        this.freeCallLimit = freeCallLimit;
    }

    async recordAndGetSummary(record) {
        await this.usageRepository.record(record);

        return this.getUserSummary(record.userId);
    }

    async getUserSummary(userId) {
        const totals = await this.usageRepository.findUserTotals(userId);
        const totalRequests = Number(totals.totalRequests);
        const exhausted = totalRequests >= this.freeCallLimit;

        return {
            totalRequests,
            freeCallLimit: this.freeCallLimit,
            freeCallsRemaining: Math.max(
                0,
                this.freeCallLimit - totalRequests
            ),
            freeAllowanceExhausted: exhausted,
            exceededFreeAllowance: totalRequests > this.freeCallLimit,
            warningCode: exhausted ? "FREE_ALLOWANCE_EXHAUSTED" : null,
            providerRequests: Number(totals.providerRequests),
            inputTokens: Number(totals.inputTokens),
            outputTokens: Number(totals.outputTokens),
            totalTokens: Number(totals.totalTokens)
        };
    }

    async getEndpointStatistics() {
        const rows = await this.usageRepository.findEndpointStatistics();

        return rows.map(row => ({
            method: row.method,
            endpoint: row.endpoint,
            totalRequests: Number(row.totalRequests),
            averageDurationMs: Math.round(Number(row.averageDurationMs)),
            totalTokens: Number(row.totalTokens)
        }));
    }
}
