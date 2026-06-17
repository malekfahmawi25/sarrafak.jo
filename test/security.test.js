const test = require("node:test");
const assert = require("node:assert/strict");

process.env.APP_SECRET = "test-app-secret-that-is-at-least-32-characters";
process.env.PIN_PEPPER = "test-pin-pepper-that-is-at-least-32-characters";

const {
    createSessionToken,
    hashPin,
    hashPrivateValue,
    hashToken,
    validateSecurityConfig,
    verifyPin
} = require("../security");

test("security config rejects placeholder secrets", () => {
    const originalAppSecret = process.env.APP_SECRET;
    const originalPinPepper = process.env.PIN_PEPPER;

    try {
        process.env.APP_SECRET = "replace-with-a-real-random-secret-at-least-32-characters";
        process.env.PIN_PEPPER = "test-pin-pepper-that-is-at-least-32-characters";
        assert.throws(() => validateSecurityConfig(), /APP_SECRET must be replaced/);

        process.env.APP_SECRET = "test-app-secret-that-is-at-least-32-characters";
        process.env.PIN_PEPPER = "replace-with-a-different-real-random-secret-at-least-32-characters";
        assert.throws(() => validateSecurityConfig(), /PIN_PEPPER must be replaced/);
    } finally {
        process.env.APP_SECRET = originalAppSecret;
        process.env.PIN_PEPPER = originalPinPepper;
    }
});

test("PIN hashes verify only the correct PIN", async () => {
    const hash = await hashPin("1234");
    assert.equal(await verifyPin("1234", hash), true);
    assert.equal(await verifyPin("9999", hash), false);
    assert.equal(hash.includes("1234"), false);
});

test("session tokens are random and only their hashes need storage", () => {
    const first = createSessionToken();
    const second = createSessionToken();
    assert.notEqual(first, second);
    assert.equal(first.length, 43);
    assert.match(hashToken(first), /^[a-f0-9]{64}$/);
});

test("private throttle keys do not expose their input", () => {
    const value = hashPrivateValue("account", "1001");
    assert.match(value, /^[a-f0-9]{64}$/);
    assert.equal(value.includes("1001"), false);
});
