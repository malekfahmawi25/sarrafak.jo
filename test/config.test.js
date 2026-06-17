const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const configSource = fs.readFileSync(path.join(__dirname, "..", "config.js"), "utf8");

function apiOriginFor(hostname, protocol = "https:", port = "", search = "") {
    const storage = new Map();
    const window = {
        location: { hostname, protocol, port, search },
        localStorage: {
            getItem: (key) => storage.get(key) || "",
            setItem: (key, value) => storage.set(key, String(value))
        }
    };
    vm.runInNewContext(configSource, { window, Set, URLSearchParams });
    return window.SARRAFAK_API_ORIGIN;
}

test("Live Server previews use the local API", () => {
    assert.equal(
        apiOriginFor("127.0.0.1", "http:", "5500"),
        "http://127.0.0.1:3000"
    );
    assert.equal(
        apiOriginFor("localhost", "http:", "5500"),
        "http://localhost:3000"
    );
});

test("the local Node server uses its own origin", () => {
    assert.equal(apiOriginFor("127.0.0.1", "http:", "3000"), "");
});

test("GitHub Pages uses the Render API", () => {
    assert.equal(
        apiOriginFor("malekfahmawi25.github.io"),
        "https://sarrafak-web.onrender.com"
    );
});

test("Render uses its own origin", () => {
    assert.equal(apiOriginFor("sarrafak-web.onrender.com"), "");
});

test("URL api parameter overrides the default backend", () => {
    assert.equal(
        apiOriginFor("127.0.0.1", "http:", "5500", "?api=https://custom-service.onrender.com/"),
        "https://custom-service.onrender.com"
    );
});
