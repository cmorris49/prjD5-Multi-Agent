// Accumulates provider request and token usage for one authenticated API call.
import { AsyncLocalStorage } from "node:async_hooks";

class UsageContext {
    #storage = new AsyncLocalStorage();

    run(callback) {
        const usage = {
            providerRequests: 0,
            inputTokens: 0,
            outputTokens: 0,
            totalTokens: 0
        };

        return this.#storage.run(usage, () => callback(usage));
    }

    recordProviderRequest() {
        const usage = this.#storage.getStore();

        if (usage) {
            usage.providerRequests += 1;
        }
    }

    recordTokenUsage(providerUsage) {
        const usage = this.#storage.getStore();

        if (!usage || !providerUsage) {
            return;
        }

        const inputTokens = this.#toCount(
            providerUsage.input_tokens ??
            providerUsage.prompt_tokens ??
            providerUsage.promptTokenCount
        );
        const outputTokens = this.#toCount(
            providerUsage.output_tokens ??
            providerUsage.completion_tokens ??
            providerUsage.candidatesTokenCount
        );
        const reportedTotal = this.#toCount(
            providerUsage.total_tokens ??
            providerUsage.totalTokenCount
        );

        usage.inputTokens += inputTokens;
        usage.outputTokens += outputTokens;
        usage.totalTokens += reportedTotal || inputTokens + outputTokens;
    }

    #toCount(value) {
        const number = Number(value);

        return Number.isFinite(number) && number >= 0
            ? Math.trunc(number)
            : 0;
    }
}

export const usageContext = new UsageContext();
