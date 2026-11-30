import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const specificationUrl = new URL("../docs/openapi.json", import.meta.url);

async function loadSpecification() {
    return JSON.parse(await readFile(specificationUrl, "utf8"));
}

test("OpenAPI document covers the versioned API and required methods", async () => {
    const specification = await loadSpecification();
    const methods = new Set();
    let operationCount = 0;

    for (const [path, pathItem] of Object.entries(specification.paths)) {
        assert.match(path, /^\/api\/v1\//);

        for (const method of ["get", "post", "put", "patch", "delete"]) {
            if (pathItem[method]) {
                operationCount += 1;
                methods.add(method);
            }
        }
    }

    assert.ok(operationCount >= 8);
    assert.ok(methods.has("get"));
    assert.ok(methods.has("post"));
    assert.ok(methods.has("patch"));
    assert.ok(methods.has("delete"));
    assert.deepEqual(
        specification.components.securitySchemes.cookieAuth,
        {
            type: "apiKey",
            in: "cookie",
            name: "auth_session",
            description: specification.components.securitySchemes
                .cookieAuth.description
        }
    );
});

test("all internal OpenAPI references resolve", async () => {
    const specification = await loadSpecification();
    const references = [];

    const collectReferences = value => {
        if (!value || typeof value !== "object") {
            return;
        }

        if (typeof value.$ref === "string") {
            references.push(value.$ref);
        }

        Object.values(value).forEach(collectReferences);
    };

    collectReferences(specification);
    assert.ok(references.length > 0);

    for (const reference of references) {
        assert.match(reference, /^#\//);
        let resolved = specification;

        for (const segment of reference.slice(2).split("/")) {
            const key = segment.replace(/~1/g, "/").replace(/~0/g, "~");
            resolved = resolved?.[key];
        }

        assert.notEqual(resolved, undefined, reference);
    }
});
