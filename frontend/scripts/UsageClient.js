// Loads current-user consumption and administrator endpoint statistics.
export class UsageClient {
    constructor(apiClient) {
        this.apiClient = apiClient;
    }

    async getCurrentUserUsage() {
        const data = await this.apiClient.request("/api/v1/usage/me");

        return data.usage;
    }

    async getEndpointStatistics() {
        const data = await this.apiClient.request(
            "/api/v1/admin/endpoints/statistics"
        );

        return data.endpoints;
    }
}
