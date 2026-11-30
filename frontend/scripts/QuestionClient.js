// Wraps the versioned saved-question CRUD endpoints.
export class QuestionClient {
    constructor(apiClient) {
        this.apiClient = apiClient;
    }

    list() {
        return this.apiClient.request("/api/v1/questions");
    }

    get(id) {
        return this.apiClient.request(`/api/v1/questions/${id}`);
    }

    create(title, prompt) {
        return this.apiClient.request("/api/v1/questions", {
            method: "POST",
            body: { title, prompt }
        });
    }

    update(id, values) {
        return this.apiClient.request(`/api/v1/questions/${id}`, {
            method: "PATCH",
            body: values
        });
    }

    delete(id) {
        return this.apiClient.request(`/api/v1/questions/${id}`, {
            method: "DELETE"
        });
    }
}
