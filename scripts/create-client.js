const { closePool } = require("../db");
const { createClientRecord } = require("../banking");

function required(name) {
    const value = String(process.env[name] || "").trim();
    if (!value) throw new Error(`${name} is required.`);
    return value;
}

async function createClient() {
    const accountNumber = required("NEW_ACCOUNT_NUMBER");
    const name = required("NEW_CLIENT_NAME");
    const phone = required("NEW_CLIENT_PHONE");
    const pinCode = required("NEW_CLIENT_PIN");
    const balance = Number(process.env.NEW_CLIENT_BALANCE || 0);

    await createClientRecord({ accountNumber, name, phone, pinCode, balance });

    console.log(`Created account ${accountNumber}.`);
}

createClient()
    .then(() => closePool())
    .catch(async (error) => {
        console.error(error.message);
        await closePool().catch(() => {});
        process.exitCode = 1;
    });
