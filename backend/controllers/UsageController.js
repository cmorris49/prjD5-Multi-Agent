// Serves current-user consumption and administrator endpoint statistics.
export class UsageController {
    constructor(authenticationGuard, authorizationService, usageService) {
        this.authenticationGuard = authenticationGuard;
        this.authorizationService = authorizationService;
        this.usageService = usageService;
    }

    async getCurrentUserUsage(request) {
        const user = await this.authenticationGuard.authenticate(request);
        const usage = await this.usageService.getUserSummary(user.id);

        return { status: 200, body: { usage } };
    }

    async getEndpointStatistics(request) {
        const user = await this.authenticationGuard.authenticate(request);
        this.authorizationService.requireRole(user, "administrator");
        const endpoints = await this.usageService.getEndpointStatistics();

        return { status: 200, body: { endpoints } };
    }
}
