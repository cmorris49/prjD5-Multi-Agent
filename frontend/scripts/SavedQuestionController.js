// Manages the saved-question CRUD interface and keeps usage totals current.
import { ApiError } from "./ApiClient.js";

export class SavedQuestionController {
    constructor({
        questionClient,
        localization,
        navigation,
        form,
        titleInput,
        promptInput,
        mainPromptInput,
        submitButton,
        cancelButton,
        tableContainer,
        tableBody,
        statusElement,
        onUsage
    }) {
        this.questionClient = questionClient;
        this.localization = localization;
        this.navigation = navigation;
        this.form = form;
        this.titleInput = titleInput;
        this.promptInput = promptInput;
        this.mainPromptInput = mainPromptInput;
        this.submitButton = submitButton;
        this.cancelButton = cancelButton;
        this.tableContainer = tableContainer;
        this.tableBody = tableBody;
        this.statusElement = statusElement;
        this.onUsage = onUsage;
        this.editingId = null;
        this.questions = [];
    }

    async initialize() {
        this.form.addEventListener("submit", event => {
            this.#handleSubmit(event);
        });
        this.cancelButton.addEventListener("click", () => this.#resetForm());
        await this.#loadQuestions();
    }

    async #loadQuestions() {
        this.#setStatus("user.loadingSavedQuestions");

        try {
            const data = await this.questionClient.list();
            this.onUsage?.(data.usage);
            this.questions = data.questions ?? [];
            this.#renderQuestions(this.questions);
        } catch (error) {
            this.#handleError(error);
        }
    }

    async saveAskedQuestion(prompt) {
        const normalizedPrompt = prompt.trim();

        if (!normalizedPrompt) {
            return;
        }

        try {
            const data = await this.questionClient.create(
                this.#createAutomaticTitle(normalizedPrompt),
                normalizedPrompt
            );

            this.onUsage?.(data.usage);
            this.#upsertQuestion(data.question);
            this.#setStatus("user.questionAutomaticallySaved");
        } catch (error) {
            this.#handleError(error);
        }
    }

    async #handleSubmit(event) {
        event.preventDefault();

        if (this.editingId === null) {
            return;
        }

        const title = this.titleInput.value.trim();
        const prompt = this.promptInput.value.trim();

        if (!title || !prompt) {
            this.#setStatus("user.savedQuestionRequired");
            return;
        }

        this.submitButton.disabled = true;

        try {
            const data = await this.questionClient.update(this.editingId, {
                title,
                prompt
            });

            this.onUsage?.(data.usage);
            this.#upsertQuestion(data.question);
            this.#resetForm();
            this.#setStatus("user.savedQuestionSaved");
        } catch (error) {
            this.#handleError(error);
        } finally {
            this.submitButton.disabled = false;
        }
    }

    #renderQuestions(questions) {
        this.tableBody.replaceChildren();
        this.tableContainer.hidden = questions.length === 0;

        if (questions.length === 0) {
            this.#setStatus("user.noSavedQuestions");
            return;
        }

        this.statusElement.textContent = "";

        for (const question of questions) {
            const row = document.createElement("tr");
            const titleCell = document.createElement("td");
            const promptCell = document.createElement("td");
            const actionsCell = document.createElement("td");

            titleCell.textContent = question.title;
            promptCell.textContent = question.prompt;
            actionsCell.className = "table-actions";
            actionsCell.append(
                this.#createActionButton("user.useSavedQuestion", () => {
                    this.#loadIntoPrompt(question.id);
                }),
                this.#createActionButton("user.editSavedQuestion", () => {
                    this.#beginEdit(question.id);
                }),
                this.#createActionButton("user.deleteSavedQuestion", () => {
                    this.#deleteQuestion(question.id);
                })
            );
            row.append(titleCell, promptCell, actionsCell);
            this.tableBody.appendChild(row);
        }
    }

    #createActionButton(key, action) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "secondary-button compact-button";
        button.textContent = this.localization.get(key);
        button.addEventListener("click", action);

        return button;
    }

    async #loadIntoPrompt(id) {
        try {
            const data = await this.questionClient.get(id);
            this.onUsage?.(data.usage);
            this.mainPromptInput.value = data.question.prompt;
            this.mainPromptInput.dispatchEvent(new Event("input"));
            this.mainPromptInput.focus();
            this.#setStatus("user.savedQuestionLoaded");
        } catch (error) {
            this.#handleError(error);
        }
    }

    async #beginEdit(id) {
        try {
            const data = await this.questionClient.get(id);
            this.onUsage?.(data.usage);
            this.editingId = data.question.id;
            this.titleInput.value = data.question.title;
            this.promptInput.value = data.question.prompt;
            this.submitButton.textContent = this.localization.get(
                "user.updateSavedQuestion"
            );
            this.form.hidden = false;
            this.cancelButton.hidden = false;
            this.titleInput.focus();
        } catch (error) {
            this.#handleError(error);
        }
    }

    async #deleteQuestion(id) {
        if (!window.confirm(this.localization.get("user.confirmDeleteQuestion"))) {
            return;
        }

        try {
            const data = await this.questionClient.delete(id);
            this.onUsage?.(data.usage);

            if (this.editingId === id) {
                this.#resetForm();
            }

            this.questions = this.questions.filter(question =>
                question.id !== id
            );
            this.#renderQuestions(this.questions);
            this.#setStatus("user.savedQuestionDeleted");
        } catch (error) {
            this.#handleError(error);
        }
    }

    #resetForm() {
        this.editingId = null;
        this.form.reset();
        this.submitButton.textContent = this.localization.get(
            "user.updateSavedQuestion"
        );
        this.form.hidden = true;
        this.cancelButton.hidden = true;
    }

    #createAutomaticTitle(prompt) {
        const title = prompt.replace(/\s+/g, " ");

        return title.length <= 120
            ? title
            : `${title.slice(0, 117)}...`;
    }

    #upsertQuestion(question) {
        if (!question) {
            return;
        }

        this.questions = [
            question,
            ...this.questions.filter(existing => existing.id !== question.id)
        ];
        this.#renderQuestions(this.questions);
    }

    #setStatus(key) {
        this.statusElement.textContent = this.localization.get(key);
    }

    #handleError(error) {
        if (error instanceof ApiError && error.status === 401) {
            this.navigation.goToLogin("expired");
            return;
        }

        this.statusElement.textContent = this.localization.getError(
            error.code
        );
    }
}
