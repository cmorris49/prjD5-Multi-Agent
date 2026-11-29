// Handles HTTP requests for multi-agent collaboration and provider availability.
import { HttpError } from "../errors/HttpError.js";
import { usageContext } from "../services/UsageContext.js";

export class CollaborationController {
    constructor(
        authenticationGuard,
        collaborationService,
        usageRepository,
        maximumPromptLength = 2000
    ) {
        this.authenticationGuard = authenticationGuard;
        this.collaborationService = collaborationService;
        this.usageRepository = usageRepository;
        this.maximumPromptLength = maximumPromptLength;
    }

    async ask(request, body) {
        const user = await this.authenticationGuard.authenticate(request);

        const { prompt, options } = this.#validateRequest(body);
        return usageContext.run(async usage => {
            const startedAt = Date.now();
            let statusCode = 500;

            try {
                const result = await this.collaborationService.ask(
                    prompt,
                    options
                );

                statusCode = result.status === "failed" ? 502 : 200;

                if (result.status === "failed") {
                    return {
                        status: statusCode,
                        body: {
                            error: "ALL_PROVIDERS_FAILED",
                            ...result
                        }
                    };
                }

                return {
                    status: statusCode,
                    body: result
                };
            } finally {
                if (this.usageRepository) {
                    try {
                        await this.usageRepository.record({
                            userId: user.id,
                            endpoint: "/api/collab/ask",
                            statusCode,
                            durationMs: Date.now() - startedAt,
                            ...usage
                        });
                    } catch (error) {
                        console.error(
                            "Failed to record API usage:",
                            error.code ?? error.message
                        );
                    }
                }
            }
        });
    }

    #validateRequest(body) {
        if (!body || typeof body !== "object" || Array.isArray(body)) {
            throw new HttpError(400, "INVALID_PROMPT");
        }

        const prompt = typeof body.prompt === "string"
            ? body.prompt.trim()
            : "";

        if (!prompt || prompt.length > this.maximumPromptLength) {
            throw new HttpError(400, "INVALID_PROMPT");
        }

        const mode = body.mode ?? "consensus";

        if (mode !== "single" && mode !== "consensus") {
            throw new HttpError(400, "INVALID_MODE");
        }

        const validAgentIds = new Set([
            "optimist",
            "skeptic",
            "logical_analyst",
            "creative_thinker",
            "pragmatist"
        ]);
        const agentId = body.agent;

        if (mode === "single" && !validAgentIds.has(agentId)) {
            throw new HttpError(400, "INVALID_AGENT");
        }

        if (body.includeHistory !== undefined &&
            typeof body.includeHistory !== "boolean") {
            throw new HttpError(400, "INVALID_INCLUDE_HISTORY");
        }

        return {
            prompt,
            options: {
                mode,
                agentId,
                includeHistory: body.includeHistory ?? false
            }
        };
    }
}
