// Configures the application services and runs the backend HTTP server.
import http from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { absolutePath as swaggerUiAbsolutePath } from "swagger-ui-dist";
import { AuthController } from "./controllers/AuthController.js";
import { CollaborationController } from "./controllers/CollaborationController.js";
import { QuestionController } from "./controllers/QuestionController.js";
import { UsageController } from "./controllers/UsageController.js";
import { Database } from "./database/Database.js";
import { HttpError } from "./errors/HttpError.js";
import { QuestionRepository } from "./repositories/QuestionRepository.js";
import { UsageRepository } from "./repositories/UsageRepository.js";
import { UserRepository } from "./repositories/UserRepository.js";
import { ClientAddressResolver } from "./security/ClientAddressResolver.js";
import { CorsPolicy } from "./security/CorsPolicy.js";
import { FixedWindowRateLimiter } from "./security/FixedWindowRateLimiter.js";
import { AuthenticationGuard } from "./services/auth/AuthenticationGuard.js";
import { AuthenticationService } from "./services/auth/AuthenticationService.js";
import { AuthorizationService } from "./services/auth/AuthorizationService.js";
import { AuthValidator } from "./services/auth/AuthValidator.js";
import { CookieService } from "./services/auth/CookieService.js";
import { JwtService } from "./services/auth/JwtService.js";
import { PasswordHasher } from "./services/auth/PasswordHasher.js";
import { AgentCatalog } from "./services/agents.js";
import { CollaborationService } from "./services/CollaborationService.js";
import { ProviderService } from "./services/providerService.js";
import { QuestionService } from "./services/QuestionService.js";
import { UsageService } from "./services/UsageService.js";

const PORT = Number(process.env.PORT || 3000);
const MAX_BODY_SIZE = 10000;
const MAX_PROMPT_LENGTH = 2000;
const DOCS_DIRECTORY = fileURLToPath(new URL("./docs", import.meta.url));
const SWAGGER_UI_DIRECTORY = swaggerUiAbsolutePath();
const DOCS_ASSETS = new Map([
    ["/doc/", {
        path: path.join(DOCS_DIRECTORY, "index.html"),
        contentType: "text/html; charset=utf-8",
        cacheControl: "no-store"
    }],
    ["/doc/openapi.json", {
        path: path.join(DOCS_DIRECTORY, "openapi.json"),
        contentType: "application/json; charset=utf-8",
        cacheControl: "no-store"
    }],
    ["/doc/swagger-initializer.js", {
        path: path.join(DOCS_DIRECTORY, "swagger-initializer.js"),
        contentType: "text/javascript; charset=utf-8",
        cacheControl: "no-store"
    }],
    ["/doc/swagger-ui.css", {
        path: path.join(SWAGGER_UI_DIRECTORY, "swagger-ui.css"),
        contentType: "text/css; charset=utf-8",
        cacheControl: "public, max-age=86400"
    }],
    ["/doc/swagger-ui-bundle.js", {
        path: path.join(SWAGGER_UI_DIRECTORY, "swagger-ui-bundle.js"),
        contentType: "text/javascript; charset=utf-8",
        cacheControl: "public, max-age=86400"
    }],
    ["/doc/swagger-ui-standalone-preset.js", {
        path: path.join(
            SWAGGER_UI_DIRECTORY,
            "swagger-ui-standalone-preset.js"
        ),
        contentType: "text/javascript; charset=utf-8",
        cacheControl: "public, max-age=86400"
    }]
]);

class ApiServer {
    constructor({
        providerService = new ProviderService(),
        database = new Database(),
        corsPolicy = new CorsPolicy(),
        authController = null,
        collaborationController = null
    } = {}) {
        this.providerService = providerService;
        this.database = database;
        this.corsPolicy = corsPolicy;
        this.usageService = new UsageService(
            new UsageRepository(this.database)
        );
        this.authController = authController ?? this.#createAuthController();
        this.collaborationController = collaborationController ??
            this.#createCollaborationController();
        this.questionController = this.#createQuestionController();
        this.usageController = this.#createUsageController();
        this.isStopping = false;

        this.server = http.createServer(
            (req, res) => this.handleRequest(req, res)
        );
    }

    sendJson(res, status, data, headers = {}) {
        res.writeHead(status, {
            "Content-Type": "application/json; charset=utf-8",
            "X-Content-Type-Options": "nosniff",
            ...headers
        });

        res.end(JSON.stringify(data));
    }

    async sendFile(res, asset) {
        const information = await stat(asset.path);
        res.writeHead(200, {
            "Content-Type": asset.contentType,
            "Content-Length": information.size,
            "Cache-Control": asset.cacheControl,
            "Content-Security-Policy": [
                "default-src 'self'",
                "script-src 'self'",
                "style-src 'self' 'unsafe-inline'",
                "img-src 'self' data:",
                "font-src 'self' data:",
                "connect-src 'self'"
            ].join("; "),
            "X-Content-Type-Options": "nosniff",
            "X-Frame-Options": "DENY"
        });
        await pipeline(createReadStream(asset.path), res);
    }

    async readJson(req) {
        if (!req.headers["content-type"]?.startsWith("application/json")) {
            throw new HttpError(415, "INVALID_CONTENT_TYPE");
        }

        const chunks = [];
        let size = 0;

        for await (const chunk of req) {
            size += chunk.length;

            if (size > MAX_BODY_SIZE) {
                throw new HttpError(413, "REQUEST_TOO_LARGE");
            }

            chunks.push(chunk);
        }

        try {
            return JSON.parse(Buffer.concat(chunks).toString("utf8"));
        } catch {
            throw new HttpError(400, "INVALID_JSON");
        }
    }

    async handleRequest(req, res) {
        const pathname = new URL(req.url, "https://api.cmorris.xyz").pathname;

        try {
            if (await this.#handleDocumentationRequest(req, res, pathname)) {
                return;
            }

            if (pathname.startsWith("/api/")) {
                const isPreflight = this.corsPolicy.prepare(req, res);

                if (isPreflight) {
                    res.writeHead(204);
                    return res.end();
                }
            }

            if (
                req.method === "GET" &&
                ["/", "/health"].includes(pathname)
            ) {
                return this.sendJson(res, 200, { status: "ok" });
            }

            const authResult = await this.#handleAuthRequest(req, pathname);

            if (authResult) {
                return this.sendJson(
                    res,
                    authResult.status,
                    authResult.body,
                    authResult.headers
                );
            }

            const usageResult = await this.#handleUsageRequest(req, pathname);

            if (usageResult) {
                return this.sendJson(
                    res,
                    usageResult.status,
                    usageResult.body,
                    usageResult.headers
                );
            }

            const questionResult = await this.#handleQuestionRequest(
                req,
                pathname
            );

            if (questionResult) {
                return this.sendJson(
                    res,
                    questionResult.status,
                    questionResult.body,
                    questionResult.headers
                );
            }

            if (req.method === "POST" && [
                "/api/v1/collaborations",
                "/api/collab/ask"
            ].includes(pathname)) {
                const body = await this.readJson(req);
                const result = await this.collaborationController.ask(
                    req,
                    body
                );

                return this.sendJson(
                    res,
                    result.status,
                    result.body,
                    result.headers
                );
            }

            return this.sendJson(res, 404, {
                error: "NOT_FOUND"
            });

        } catch (error) {
            if (error instanceof HttpError) {
                return this.sendJson(res, error.status, {
                    error: error.code
                }, error.headers);
            }

            console.error(
                "Server error:",
                error.code ?? error.name ?? "UNKNOWN_ERROR"
            );

            return this.sendJson(res, 500, {
                error: "SERVER_ERROR"
            });
        }
    }

    async #handleDocumentationRequest(request, response, pathname) {
        if (pathname !== "/doc" && !pathname.startsWith("/doc/")) {
            return false;
        }

        if (request.method !== "GET") {
            this.sendJson(response, 405, { error: "METHOD_NOT_ALLOWED" }, {
                Allow: "GET"
            });
            return true;
        }

        if (pathname === "/doc") {
            response.writeHead(308, {
                Location: "/doc/",
                "Cache-Control": "no-store"
            });
            response.end();
            return true;
        }

        const asset = DOCS_ASSETS.get(pathname);

        if (!asset) {
            this.sendJson(response, 404, { error: "NOT_FOUND" });
            return true;
        }

        await this.sendFile(response, asset);
        return true;
    }

    async #handleAuthRequest(request, pathname) {
        if (request.method === "POST" && [
            "/api/v1/auth/register",
            "/api/auth/register"
        ].includes(pathname)) {
            const body = await this.readJson(request);

            return this.authController.register(body);
        }

        if (request.method === "POST" && [
            "/api/v1/auth/login",
            "/api/auth/login"
        ].includes(pathname)) {
            const body = await this.readJson(request);

            return this.authController.login(request, body);
        }

        if (request.method === "POST" && [
            "/api/v1/auth/logout",
            "/api/auth/logout"
        ].includes(pathname)) {
            return this.authController.logout();
        }

        if (request.method === "GET" && [
            "/api/v1/users/me",
            "/api/auth/me"
        ].includes(pathname)) {
            return this.authController.getCurrentUser(request);
        }

        if (request.method === "GET" && [
            "/api/v1/admin/users/usage",
            "/api/admin/users"
        ].includes(pathname)) {
            return this.authController.getUsers(request);
        }

        return null;
    }

    async #handleUsageRequest(request, pathname) {
        if (request.method === "GET" && pathname === "/api/v1/usage/me") {
            return this.usageController.getCurrentUserUsage(request);
        }

        if (request.method === "GET" &&
            pathname === "/api/v1/admin/endpoints/statistics") {
            return this.usageController.getEndpointStatistics(request);
        }

        return null;
    }

    async #handleQuestionRequest(request, pathname) {
        const match = /^\/api\/v1\/questions(?:\/([^/]+))?$/.exec(pathname);

        if (!match) {
            return null;
        }

        const id = match[1] ?? null;

        if (request.method === "GET") {
            return id
                ? this.questionController.get(request, id)
                : this.questionController.list(request);
        }

        if (request.method === "POST" && !id) {
            return this.questionController.create(
                request,
                await this.readJson(request)
            );
        }

        if (request.method === "PATCH" && id) {
            return this.questionController.update(
                request,
                id,
                await this.readJson(request)
            );
        }

        if (request.method === "DELETE" && id) {
            return this.questionController.delete(request, id);
        }

        return {
            status: 405,
            headers: {
                Allow: id ? "GET, PATCH, DELETE" : "GET, POST"
            },
            body: { error: "METHOD_NOT_ALLOWED" }
        };
    }

    #createAuthController() {
        const userRepository = new UserRepository(this.database);
        const passwordHasher = new PasswordHasher(
            Number(process.env.BCRYPT_ROUNDS || 12)
        );
        const jwtService = new JwtService();
        const cookieService = new CookieService();
        const authValidator = new AuthValidator();
        const authenticationService = new AuthenticationService(
            userRepository,
            passwordHasher,
            jwtService,
            authValidator
        );
        const authenticationGuard = new AuthenticationGuard(
            cookieService,
            jwtService,
            userRepository
        );

        return new AuthController({
            authenticationService,
            authenticationGuard,
            authorizationService: new AuthorizationService(),
            userRepository,
            cookieService,
            loginRateLimiter: new FixedWindowRateLimiter({
                maximumAttempts: Number(
                    process.env.LOGIN_RATE_LIMIT_MAX || 5
                ),
                windowMs: Number(
                    process.env.LOGIN_RATE_LIMIT_WINDOW_MS || 900000
                )
            }),
            clientAddressResolver: new ClientAddressResolver()
        });
    }

    #createCollaborationController() {
        const agentCatalog = new AgentCatalog();
        const collaborationService = new CollaborationService(
            this.providerService,
            agentCatalog
        );

        return new CollaborationController(
            this.authController.authenticationGuard,
            collaborationService,
            this.usageService,
            MAX_PROMPT_LENGTH
        );
    }

    #createQuestionController() {
        const questionRepository = new QuestionRepository(this.database);
        const questionService = new QuestionService(questionRepository);

        return new QuestionController(
            this.authController.authenticationGuard,
            questionService,
            this.usageService
        );
    }

    #createUsageController() {
        return new UsageController(
            this.authController.authenticationGuard,
            new AuthorizationService(),
            this.usageService
        );
    }

    start() {
        this.server.listen(PORT, () => {
            console.log(`Server running on port ${PORT}.`);
        });

        process.once("SIGINT", () => this.stop("SIGINT"));
        process.once("SIGTERM", () => this.stop("SIGTERM"));
    }

    async stop(signal) {
        if (this.isStopping) {
            return;
        }

        this.isStopping = true;
        console.log(`${signal} received. Shutting down.`);

        try {
            await new Promise((resolve, reject) => {
                this.server.close(error => {
                    if (error) {
                        reject(error);
                        return;
                    }

                    resolve();
                });
            });
        } catch (error) {
            console.error("Shutdown error:", error);
            process.exitCode = 1;
        } finally {
            try {
                await this.database.close();
            } catch (error) {
                console.error("Database shutdown error:", error);
                process.exitCode = 1;
            }
        }
    }
}

const app = new ApiServer();
app.start();
