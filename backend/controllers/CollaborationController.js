// Handles HTTP requests for multi-agent collaboration and provider availability.
import { HttpError } from "../errors/HttpError.js";
import { usageContext } from "../services/UsageContext.js";

export class CollaborationController {
    constructor(
        authenticationGuard,
        collaborationService,
        usageService,
        maximumPromptLength = 2000
    ) {
        this.authenticationGuard = authenticationGuard;
        this.collaborationService = collaborationService;
        this.usageService = usageService;
        this.maximumPromptLength = maximumPromptLength;
    }

    async ask(request, body) {
        const user = await this.authenticationGuard.authenticate(request);

        const { prompt, options } = this.#validateRequest(body);
        return usageContext.run(async usage => {
            const startedAt = Date.now();
            let statusCode = 500;
            let response;
            let usageSummary = null;

            try {
                const result = await this.collaborationService.ask(
                    prompt,
                    options
                );

                statusCode = result.status === "failed" ? 502 : 200;

                if (result.status === "failed") {
                    response = {
                        status: statusCode,
                        body: {
                            error: "ALL_PROVIDERS_FAILED",
                            ...result
                        }
                    };
                } else {
                    response = {
                        status: statusCode,
                        body: result
                    };
                }
            } catch (error) {
                statusCode = Number.isInteger(error?.status)
                    ? error.status
                    : 500;
                throw error;
            } finally {
                if (this.usageService) {
                    try {
                        usageSummary = await this.usageService
                            .recordAndGetSummary({
                            userId: user.id,
                            httpMethod: "POST",
                            endpoint: "/api/v1/collaborations",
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

            if (usageSummary) {
                response.body.usage = usageSummary;
            }

            return response;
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
