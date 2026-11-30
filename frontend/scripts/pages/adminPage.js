// Initializes the administrator page, session checks, user list, localization, and logout behavior.
import { ApiError } from "../ApiClient.js";
import { FrontendServices } from "../FrontendServices.js";
import { LogoutController } from "../LogoutController.js";
import { en } from "../../lang/en/en.js";

class AdminPage {
    constructor(services) {
        this.services = services;
        this.emailElement = document.getElementById("adminEmail");
        this.statusElement = document.getElementById("usersStatus");
        this.tableContainer = document.getElementById("usersTableContainer");
        this.tableBody = document.getElementById("usersTableBody");
        this.endpointStatusElement = document.getElementById(
            "endpointStatsStatus"
        );
        this.endpointTableContainer = document.getElementById(
            "endpointStatsTableContainer"
        );
        this.endpointTableBody = document.getElementById(
            "endpointStatsTableBody"
        );
    }

    async initialize() {
        this.services.localization.apply("admin.pageTitle");

        try {
            const user = await this.services.session.requireRole(
                "administrator"
            );

            if (!user) {
                return;
            }

            this.emailElement.textContent = user.email;
            this.#initializeLogout();
            await Promise.all([
                this.#loadUsers(),
                this.#loadEndpointStatistics()
            ]);
        } catch (error) {
            this.#handleError(error);
        }
    }

    async #loadUsers() {
        this.statusElement.textContent = this.services.localization.get(
            "admin.loadingUsers"
        );

        try {
            const users = await this.services.authenticationClient.getUsers();

            if (users.length === 0) {
                this.statusElement.textContent = this.services.localization.get(
                    "admin.noUsers"
                );
                return;
            }

            this.statusElement.textContent = "";
            this.tableContainer.hidden = false;

            for (const user of users) {
                this.tableBody.appendChild(this.#createUserRow(user));
            }
        } catch (error) {
            this.#handleError(error);
        }
    }

    async #loadEndpointStatistics() {
        this.endpointStatusElement.textContent = this.services.localization.get(
            "admin.loadingEndpointStats"
        );

        try {
            const endpoints = await this.services.usageClient
                .getEndpointStatistics();

            if (endpoints.length === 0) {
                this.endpointStatusElement.textContent =
                    this.services.localization.get("admin.noEndpointStats");
                return;
            }

            this.endpointStatusElement.textContent = "";
            this.endpointTableContainer.hidden = false;

            for (const endpoint of endpoints) {
                const row = document.createElement("tr");
                const methodCell = document.createElement("td");
                const endpointCell = document.createElement("td");
                const requestsCell = document.createElement("td");

                methodCell.textContent = endpoint.method;
                endpointCell.textContent = endpoint.endpoint;
                requestsCell.textContent = this.#formatNumber(
                    endpoint.totalRequests
                );
                row.append(methodCell, endpointCell, requestsCell);
                this.endpointTableBody.appendChild(row);
            }
        } catch (error) {
            if (error instanceof ApiError && error.status === 401) {
                this.services.navigation.goToLogin("expired");
                return;
            }

            this.endpointStatusElement.textContent =
                this.services.localization.getError(error.code);
        }
    }

    #createUserRow(user) {
        const row = document.createElement("tr");
        const idCell = document.createElement("td");
        const emailCell = document.createElement("td");
        const roleCell = document.createElement("td");
        const usageCell = document.createElement("td");
        const createdCell = document.createElement("td");

        idCell.textContent = String(user.id);
        emailCell.textContent = user.email;
        roleCell.textContent = this.services.localization.language.roles[
            user.role
        ] ?? this.services.localization.get("admin.unknownRole");
        usageCell.textContent = [
            `${this.#formatNumber(user.totalTokens)} tokens`,
            `${this.#formatNumber(user.apiRequests)} API requests`
        ].join(" \u00b7 ");
        usageCell.title = [
            `${this.#formatNumber(user.inputTokens)} input tokens`,
            `${this.#formatNumber(user.outputTokens)} output tokens`,
            `${this.#formatNumber(user.providerRequests)} provider requests`
        ].join(" \u00b7 ");
        createdCell.textContent = this.#formatDate(user.createdAt);

        row.append(idCell, emailCell, roleCell, usageCell, createdCell);

        return row;
    }

    #formatNumber(value) {
        const number = Number(value);

        return new Intl.NumberFormat(en.locale).format(
            Number.isFinite(number) ? number : 0
        );
    }

    #formatDate(value) {
        const date = new Date(value);

        if (Number.isNaN(date.getTime())) {
            return this.services.localization.get("admin.unknownDate");
        }

        return new Intl.DateTimeFormat(en.locale, {
            dateStyle: "medium"
        }).format(date);
    }

    #initializeLogout() {
        const logoutController = new LogoutController({
            button: document.getElementById("logoutButton"),
            messageElement: this.statusElement,
            authenticationClient: this.services.authenticationClient,
            navigation: this.services.navigation,
            localization: this.services.localization
        });

        logoutController.initialize();
    }

    #handleError(error) {
        if (error instanceof ApiError && error.status === 401) {
            this.services.navigation.goToLogin("expired");
            return;
        }

        this.statusElement.textContent = this.services.localization.getError(
            error.code
        );
    }
}

const page = new AdminPage(new FrontendServices(en));
await page.initialize();
