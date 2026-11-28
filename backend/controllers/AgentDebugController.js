export class AgentDebugController {
    constructor(authenticationGuard, authorizationService, debugLog) {
        this.authenticationGuard = authenticationGuard;
        this.authorizationService = authorizationService;
        this.debugLog = debugLog;
    }

    async getLogs(request) {
        const user = await this.authenticationGuard.authenticate(request);
        this.authorizationService.requireRole(user, "administrator");

        return {
            status: 200,
            headers: { "Cache-Control": "no-store" },
            body: { entries: this.debugLog.getEntries() }
        };
    }
}
