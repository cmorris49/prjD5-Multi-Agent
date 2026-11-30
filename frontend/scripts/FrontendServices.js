// Constructs and exposes the shared service clients used by frontend pages.
import { ApiClient } from "./ApiClient.js";
import { AuthenticationClient } from "./AuthenticationClient.js";
import { CollaborationClient } from "./CollaborationClient.js";
import { FormValidator } from "./FormValidator.js";
import { LocalizationService } from "./LocalizationService.js";
import { NavigationService } from "./NavigationService.js";
import { QuestionClient } from "./QuestionClient.js";
import { SessionService } from "./SessionService.js";
import { UsageClient } from "./UsageClient.js";
import { frontendConfig } from "./config.js";

export class FrontendServices {
    constructor(language) {
        const apiClient = new ApiClient(frontendConfig.apiBaseUrl);

        this.authenticationClient = new AuthenticationClient(apiClient);
        this.collaborationClient = new CollaborationClient(apiClient);
        this.questionClient = new QuestionClient(apiClient);
        this.usageClient = new UsageClient(apiClient);
        this.localization = new LocalizationService(language);
        this.navigation = new NavigationService();
        this.validator = new FormValidator();
        this.session = new SessionService(
            this.authenticationClient,
            this.navigation
        );
    }
}
