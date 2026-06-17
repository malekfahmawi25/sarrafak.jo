const { randomUUID } = require("node:crypto");
const { query, withTransaction } = require("./db");
const {
    createSessionToken,
    hashPin,
    hashPrivateValue,
    hashToken,
    verifyPin
} = require("./security");

const LOGIN_WINDOW_MINUTES = 15;
const LOGIN_BLOCK_MINUTES = 15;
const LOGIN_MAX_FAILURES = 5;
const TRANSACTION_HISTORY_LIMIT = 50;
const MAX_TRANSACTION_AMOUNT = 1_000_000;
const MAX_CLIENT_LIST_LIMIT = 50;
const DEFAULT_ADMIN_CLIENT_LIMIT = 10;
const MAX_TRANSACTION_LIST_LIMIT = 100;

function envInteger(name, fallback, minimum, maximum) {
    const value = Number(process.env[name] || fallback);
    if (!Number.isInteger(value) || value < minimum || value > maximum) {
        throw new Error(`${name} must be an integer between ${minimum} and ${maximum}.`);
    }
    return value;
}

function moneyFromCents(cents) {
    const value = BigInt(cents);
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
        throw new Error("Stored money value exceeds the safe application limit.");
    }
    return Number(value) / 100;
}

function centsFromAmount(amount) {
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > MAX_TRANSACTION_AMOUNT) {
        throw new Error("Invalid transaction amount.");
    }
    return BigInt(amount) * 100n;
}

function centsFromBalance(balance) {
    if (!Number.isSafeInteger(balance) || balance < 0 || balance > MAX_TRANSACTION_AMOUNT) {
        throw new Error("Invalid opening balance.");
    }
    return BigInt(balance) * 100n;
}

function validateAccountNumber(accountNumber) {
    const value = String(accountNumber || "").trim();
    if (!/^\d{4,32}$/.test(value)) {
        throw new Error("INVALID_ACCOUNT_NUMBER");
    }
    return value;
}

function validateClientName(name) {
    const value = String(name || "").trim();
    if (value.length < 2 || value.length > 160) {
        throw new Error("INVALID_CLIENT_NAME");
    }
    return value;
}

function validatePhone(phone) {
    const value = String(phone || "").trim();
    if (value.length < 7 || value.length > 32) {
        throw new Error("INVALID_CLIENT_PHONE");
    }
    return value;
}

function clampLimit(rawLimit, fallback, maximum) {
    const limit = Number(rawLimit || fallback);
    if (!Number.isInteger(limit) || limit < 1) return fallback;
    return Math.min(limit, maximum);
}

function clampPage(rawPage) {
    const page = Number(rawPage || 1);
    if (!Number.isInteger(page) || page < 1) return 1;
    return Math.min(page, 10_000);
}

function escapeLike(value) {
    return String(value || "").trim().replace(/[\\%_]/g, "\\$&");
}

function publicAdminClient(client) {
    return {
        accountNumber: client.account_number,
        name: client.name,
        phone: client.phone,
        balance: moneyFromCents(client.balance_cents),
        createdAt: client.created_at,
        updatedAt: client.updated_at,
        status: client.deleted_at ? "deleted" : "active"
    };
}

function adminClientFilters({ search = "", minBalance = "", maxBalance = "" } = {}) {
    const filters = ["deleted_at IS NULL"];
    const values = [];
    const queryText = String(search || "").trim();

    if (queryText) {
        values.push(`%${escapeLike(queryText)}%`);
        filters.push(`(
            account_number ILIKE $${values.length} ESCAPE '\\'
            OR name ILIKE $${values.length} ESCAPE '\\'
            OR phone ILIKE $${values.length} ESCAPE '\\'
        )`);
    }

    if (minBalance !== "" && minBalance !== null && minBalance !== undefined) {
        const minCents = centsFromBalance(Number(minBalance));
        values.push(minCents.toString());
        filters.push(`balance_cents >= $${values.length}`);
    }

    if (maxBalance !== "" && maxBalance !== null && maxBalance !== undefined) {
        const maxCents = centsFromBalance(Number(maxBalance));
        values.push(maxCents.toString());
        filters.push(`balance_cents <= $${values.length}`);
    }

    return {
        whereSql: filters.join(" AND "),
        values
    };
}

async function getPublicClient(clientId, executor = { query }) {
    const clientResult = await executor.query(
        `SELECT id, account_number, name, phone, balance_cents
         FROM clients
         WHERE id = $1 AND deleted_at IS NULL`,
        [clientId]
    );
    const client = clientResult.rows[0];
    if (!client) return null;

    const transactionsResult = await executor.query(
        `SELECT type, amount_cents, created_at
         FROM transactions
         WHERE client_id = $1
         ORDER BY created_at DESC
         LIMIT $2`,
        [clientId, TRANSACTION_HISTORY_LIMIT]
    );

    return {
        accountNumber: client.account_number,
        name: client.name,
        phone: client.phone,
        balance: moneyFromCents(client.balance_cents),
        transactions: transactionsResult.rows.map((transaction) => ({
            type: transaction.type,
            amount: moneyFromCents(transaction.amount_cents),
            date: transaction.created_at
        }))
    };
}

async function createClientRecord({ accountNumber, name, phone, pinCode, balance = 0 }) {
    const cleanAccountNumber = validateAccountNumber(accountNumber);
    const cleanName = validateClientName(name);
    const cleanPhone = validatePhone(phone);
    const pinHash = await hashPin(pinCode);
    const openingBalanceCents = centsFromBalance(Number(balance || 0));
    const clientId = randomUUID();

    try {
        await query(
            `INSERT INTO clients (
                id, account_number, pin_hash, name, phone, balance_cents
             )
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [
                clientId,
                cleanAccountNumber,
                pinHash,
                cleanName,
                cleanPhone,
                openingBalanceCents.toString()
            ]
        );
    } catch (error) {
        if (error.code === "23505") {
            throw new Error("ACCOUNT_EXISTS");
        }
        if (error.code === "23514" || error.message.startsWith("INVALID_")) {
            throw new Error("INVALID_CLIENT");
        }
        throw error;
    }

    return getPublicClient(clientId);
}

async function findClients(search = "", rawLimit = 25) {
    const limit = clampLimit(rawLimit, 25, MAX_CLIENT_LIST_LIMIT);
    const queryText = String(search || "").trim();
    const likeQuery = `%${escapeLike(queryText)}%`;

    const result = await query(
        `SELECT id, account_number, name, phone, balance_cents, created_at, updated_at
         FROM clients
         WHERE deleted_at IS NULL
           AND (
                $1 = ''
                OR account_number ILIKE $2 ESCAPE '\\'
                OR name ILIKE $2 ESCAPE '\\'
                OR phone ILIKE $2 ESCAPE '\\'
           )
         ORDER BY updated_at DESC, created_at DESC
         LIMIT $3`,
        [queryText, likeQuery, limit]
    );

    return result.rows.map((client) => ({
        id: client.id,
        accountNumber: client.account_number,
        name: client.name,
        phone: client.phone,
        balance: moneyFromCents(client.balance_cents),
        createdAt: client.created_at,
        updatedAt: client.updated_at
    }));
}

async function listAdminClients({
    search = "",
    minBalance = "",
    maxBalance = "",
    page: rawPage = 1,
    limit: rawLimit = DEFAULT_ADMIN_CLIENT_LIMIT
} = {}) {
    const page = clampPage(rawPage);
    const limit = clampLimit(rawLimit, DEFAULT_ADMIN_CLIENT_LIMIT, MAX_CLIENT_LIST_LIMIT);
    const offset = (page - 1) * limit;
    const filters = adminClientFilters({ search, minBalance, maxBalance });

    const countResult = await query(
        `SELECT COUNT(*)::INTEGER AS total_count,
                COALESCE(SUM(balance_cents), 0)::TEXT AS total_balance_cents,
                MAX(updated_at) AS last_updated_at
         FROM clients
         WHERE ${filters.whereSql}`,
        filters.values
    );

    const values = [...filters.values, limit, offset];
    const limitParam = values.length - 1;
    const offsetParam = values.length;
    const clientsResult = await query(
        `SELECT account_number, name, phone, balance_cents, created_at, updated_at, deleted_at
         FROM clients
         WHERE ${filters.whereSql}
         ORDER BY updated_at DESC, created_at DESC
         LIMIT $${limitParam} OFFSET $${offsetParam}`,
        values
    );

    const total = countResult.rows[0]?.total_count || 0;
    const totalPages = Math.max(1, Math.ceil(total / limit));

    return {
        clients: clientsResult.rows.map(publicAdminClient),
        pagination: {
            page,
            limit,
            total,
            totalPages,
            hasNextPage: page < totalPages,
            hasPreviousPage: page > 1
        },
        summary: {
            totalClients: total,
            totalBalance: moneyFromCents(countResult.rows[0]?.total_balance_cents || 0),
            lastUpdatedAt: countResult.rows[0]?.last_updated_at || null
        }
    };
}

async function getAdminClient(accountNumber) {
    const cleanAccountNumber = validateAccountNumber(accountNumber);
    const result = await query(
        `SELECT account_number, name, phone, balance_cents, created_at, updated_at, deleted_at
         FROM clients
         WHERE account_number = $1 AND deleted_at IS NULL`,
        [cleanAccountNumber]
    );
    return result.rows[0] ? publicAdminClient(result.rows[0]) : null;
}

async function updateClientRecord(accountNumber, { name, phone, balance } = {}, actorClientId = null) {
    const cleanAccountNumber = validateAccountNumber(accountNumber);
    const updates = [];

    if (name !== undefined) {
        updates.push({ column: "name", value: validateClientName(name) });
    }
    if (phone !== undefined) {
        updates.push({ column: "phone", value: validatePhone(phone) });
    }
    if (balance !== undefined) {
        updates.push({ column: "balance_cents", value: centsFromBalance(Number(balance)).toString() });
    }
    if (!updates.length) {
        throw new Error("NO_CLIENT_UPDATES");
    }

    return withTransaction(async (client) => {
        const existing = await client.query(
            `SELECT id, account_number, name, phone, balance_cents
             FROM clients
             WHERE account_number = $1 AND deleted_at IS NULL
             FOR UPDATE`,
            [cleanAccountNumber]
        );
        const current = existing.rows[0];
        if (!current) return null;

        const values = updates.map((item) => item.value);
        values.push(cleanAccountNumber);
        const accountParam = values.length;
        const setSql = updates
            .map((item, index) => `${item.column} = $${index + 1}`)
            .join(", ");

        const updated = await client.query(
            `UPDATE clients
             SET ${setSql}, updated_at = NOW()
             WHERE account_number = $${accountParam} AND deleted_at IS NULL
             RETURNING account_number, name, phone, balance_cents, created_at, updated_at, deleted_at`,
            values
        );

        await recordAuditEvent(current.id, "admin_client_updated", {
            actorClientId,
            accountNumber: cleanAccountNumber,
            fields: updates.map((item) => item.column)
        }, client);

        return publicAdminClient(updated.rows[0]);
    });
}

async function deleteClientRecord(accountNumber, actorClientId = null) {
    const cleanAccountNumber = validateAccountNumber(accountNumber);

    return withTransaction(async (client) => {
        const existing = await client.query(
            `SELECT id, account_number, name, phone, balance_cents, created_at, updated_at, deleted_at
             FROM clients
             WHERE account_number = $1 AND deleted_at IS NULL
             FOR UPDATE`,
            [cleanAccountNumber]
        );
        const current = existing.rows[0];
        if (!current) return null;

        await client.query("DELETE FROM sessions WHERE client_id = $1", [current.id]);
        const deleted = await client.query(
            `UPDATE clients
             SET deleted_at = NOW(), updated_at = NOW()
             WHERE id = $1 AND deleted_at IS NULL
             RETURNING account_number, name, phone, balance_cents, created_at, updated_at, deleted_at`,
            [current.id]
        );

        await recordAuditEvent(current.id, "admin_client_deleted", {
            actorClientId,
            accountNumber: cleanAccountNumber
        }, client);

        return publicAdminClient(deleted.rows[0]);
    });
}

async function findTransactions({ search = "", limit: rawLimit = 50 } = {}) {
    const limit = clampLimit(rawLimit, 50, MAX_TRANSACTION_LIST_LIMIT);
    const queryText = String(search || "").trim();
    const values = [limit];
    let searchFilter = "";

    if (queryText) {
        values.push(`%${escapeLike(queryText)}%`);
        searchFilter = `
         WHERE clients.deleted_at IS NULL
           AND (
                clients.account_number ILIKE $2 ESCAPE '\\'
                OR clients.name ILIKE $2 ESCAPE '\\'
                OR clients.phone ILIKE $2 ESCAPE '\\'
           )`;
    } else {
        searchFilter = "WHERE clients.deleted_at IS NULL";
    }

    const result = await query(
        `SELECT
            transactions.id,
            clients.account_number,
            clients.name,
            transactions.type,
            transactions.amount_cents,
            transactions.balance_after_cents,
            transactions.created_at
         FROM transactions
         JOIN clients ON clients.id = transactions.client_id
         ${searchFilter}
         ORDER BY transactions.created_at DESC
         LIMIT $1`,
        values
    );

    return result.rows.map((transaction) => ({
        id: transaction.id,
        accountNumber: transaction.account_number,
        name: transaction.name,
        type: transaction.type,
        amount: moneyFromCents(transaction.amount_cents),
        balanceAfter: transaction.balance_after_cents === null
            ? null
            : moneyFromCents(transaction.balance_after_cents),
        date: transaction.created_at
    }));
}

async function authenticate(accountNumber, pinCode) {
    const result = await query(
        `SELECT id, pin_hash
         FROM clients
         WHERE account_number = $1 AND deleted_at IS NULL`,
        [accountNumber]
    );
    const client = result.rows[0];

    if (!client) {
        await hashPin(pinCode);
        return null;
    }

    return await verifyPin(pinCode, client.pin_hash) ? client.id : null;
}

async function createSession(clientId) {
    const token = createSessionToken();
    const tokenHash = hashToken(token);
    const ttlHours = envInteger("SESSION_TTL_HOURS", 12, 1, 168);

    await withTransaction(async (client) => {
        await client.query(
            `INSERT INTO sessions (token_hash, client_id, expires_at)
             VALUES ($1, $2, NOW() + ($3::INTEGER * INTERVAL '1 hour'))`,
            [tokenHash, clientId, ttlHours]
        );
        await client.query(
            `DELETE FROM sessions
             WHERE client_id = $1
               AND token_hash NOT IN (
                    SELECT token_hash
                    FROM sessions
                    WHERE client_id = $1 AND expires_at > NOW()
                    ORDER BY created_at DESC, token_hash DESC
                    LIMIT 5
               )`,
            [clientId]
        );
    });

    return { token, ttlSeconds: ttlHours * 60 * 60 };
}

async function getSessionClient(token) {
    if (!token) return null;

    const idleMinutes = envInteger("SESSION_IDLE_MINUTES", 30, 5, 1440);
    const sessionResult = await query(
        `UPDATE sessions
         SET last_seen_at = NOW()
         WHERE token_hash = $1
           AND expires_at > NOW()
           AND last_seen_at > NOW() - ($2::INTEGER * INTERVAL '1 minute')
         RETURNING client_id`,
        [hashToken(token), idleMinutes]
    );

    const session = sessionResult.rows[0];
    if (!session) return null;
    const publicClient = await getPublicClient(session.client_id);
    if (!publicClient) return null;
    return {
        id: session.client_id,
        publicClient
    };
}

async function deleteSession(token) {
    if (!token) return;
    await query("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)]);
}

async function deleteExpiredSecurityRecords() {
    await query("DELETE FROM sessions WHERE expires_at <= NOW() OR last_seen_at <= NOW() - INTERVAL '24 hours'");
    await query("DELETE FROM login_throttles WHERE updated_at <= NOW() - INTERVAL '24 hours'");
}

function loginThrottleKeys(accountNumber, ipAddress) {
    return [
        hashPrivateValue("account", accountNumber),
        hashPrivateValue("ip", ipAddress)
    ];
}

async function isLoginBlocked(keys) {
    const result = await query(
        `SELECT EXISTS (
            SELECT 1
            FROM login_throttles
            WHERE key_hash = ANY($1::TEXT[])
              AND blocked_until > NOW()
         ) AS blocked`,
        [keys]
    );
    return result.rows[0].blocked;
}

async function recordLoginFailure(keys) {
    await query(
        `INSERT INTO login_throttles (
            key_hash, failures, window_started_at, blocked_until, updated_at
         )
         SELECT key_hash, 1, NOW(), NULL, NOW()
         FROM UNNEST($1::TEXT[]) AS key_hash
         ON CONFLICT (key_hash) DO UPDATE SET
            failures = CASE
                WHEN login_throttles.window_started_at < NOW() - ($2::INTEGER * INTERVAL '1 minute')
                    THEN 1
                ELSE login_throttles.failures + 1
            END,
            window_started_at = CASE
                WHEN login_throttles.window_started_at < NOW() - ($2::INTEGER * INTERVAL '1 minute')
                    THEN NOW()
                ELSE login_throttles.window_started_at
            END,
            blocked_until = CASE
                WHEN login_throttles.window_started_at < NOW() - ($2::INTEGER * INTERVAL '1 minute')
                    THEN NULL
                WHEN login_throttles.failures + 1 >= $3
                    THEN NOW() + ($4::INTEGER * INTERVAL '1 minute')
                ELSE login_throttles.blocked_until
            END,
            updated_at = NOW()`,
        [keys, LOGIN_WINDOW_MINUTES, LOGIN_MAX_FAILURES, LOGIN_BLOCK_MINUTES]
    );
}

async function clearLoginFailures(keys) {
    await query("DELETE FROM login_throttles WHERE key_hash = ANY($1::TEXT[])", [keys]);
}

async function recordAuditEvent(clientId, eventType, metadata = {}, executor = { query }) {
    await executor.query(
        `INSERT INTO audit_events (id, client_id, event_type, metadata)
         VALUES ($1, $2, $3, $4::JSONB)`,
        [randomUUID(), clientId, eventType, JSON.stringify(metadata)]
    );
}

async function performTransaction(clientId, action, amount, idempotencyKey) {
    const amountCents = centsFromAmount(amount);
    const isWithdrawal = action === "withdraw" || action === "quick";
    const type = isWithdrawal ? "withdraw" : "deposit";

    return withTransaction(async (client) => {
        const accountResult = await client.query(
            `SELECT balance_cents
             FROM clients
             WHERE id = $1 AND deleted_at IS NULL
             FOR UPDATE`,
            [clientId]
        );
        if (!accountResult.rows[0]) {
            throw new Error("ACCOUNT_NOT_FOUND");
        }

        const duplicateResult = await client.query(
            `SELECT type, amount_cents
             FROM transactions
             WHERE client_id = $1 AND idempotency_key = $2`,
            [clientId, idempotencyKey]
        );
        const duplicate = duplicateResult.rows[0];
        if (duplicate) {
            if (duplicate.type !== type || BigInt(duplicate.amount_cents) !== amountCents) {
                throw new Error("IDEMPOTENCY_CONFLICT");
            }
            return { client: await getPublicClient(clientId, client), duplicate: true };
        }

        const currentBalance = BigInt(accountResult.rows[0].balance_cents);
        if (isWithdrawal && amountCents > currentBalance) {
            throw new Error("INSUFFICIENT_FUNDS");
        }
        const newBalance = isWithdrawal
            ? currentBalance - amountCents
            : currentBalance + amountCents;
        if (newBalance > BigInt(Number.MAX_SAFE_INTEGER)) {
            throw new Error("BALANCE_LIMIT");
        }

        await client.query(
            `UPDATE clients
             SET balance_cents = $1, updated_at = NOW()
             WHERE id = $2`,
            [newBalance.toString(), clientId]
        );
        await client.query(
            `INSERT INTO transactions (
                id, client_id, type, amount_cents, balance_after_cents, idempotency_key
             )
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [
                randomUUID(),
                clientId,
                type,
                amountCents.toString(),
                newBalance.toString(),
                idempotencyKey
            ]
        );
        await recordAuditEvent(clientId, type, {
            amountCents: amountCents.toString(),
            idempotencyKey
        }, client);

        return { client: await getPublicClient(clientId, client), duplicate: false };
    });
}

module.exports = {
    authenticate,
    clearLoginFailures,
    createClientRecord,
    createSession,
    deleteClientRecord,
    deleteExpiredSecurityRecords,
    deleteSession,
    findClients,
    findTransactions,
    getAdminClient,
    getPublicClient,
    getSessionClient,
    isLoginBlocked,
    listAdminClients,
    loginThrottleKeys,
    performTransaction,
    recordAuditEvent,
    recordLoginFailure,
    updateClientRecord
};
