const dbModule = require("../../config/database");
const pool = dbModule.pool || dbModule;

// ---------------------------------------------------------------
// List (Payments table + sidebar).
// One row per payment; invoice numbers come from the allocations.
// ---------------------------------------------------------------
const getAll = async ({ search = "", status = "", method = "", from = "", to = "" } = {}) => {
    const values = [];
    const conditions = [];

    if (search) {
        values.push(`%${search}%`);
        const p = `$${values.length}`;
        conditions.push(`(
            cp.payment_number LIKE ${p}
            OR COALESCE(c.display_name, '') LIKE ${p}
            OR EXISTS (
                SELECT 1
                  FROM customer_payment_allocation a2
                  JOIN invoice i2 ON i2.invoice_id = a2.invoice_id
                 WHERE a2.customer_payment_id = cp.customer_payment_id
                   AND i2.invoice_number LIKE ${p}
            )
        )`);
    }
    if (status) {
        values.push(status);
        conditions.push(`LOWER(cp.payment_status) = LOWER($${values.length})`);
    }
    if (method) {
        values.push(method);
        conditions.push(`cp.payment_method = $${values.length}`);
    }
    if (from) {
        values.push(from);
        conditions.push(`cp.payment_date >= $${values.length}`);
    }
    if (to) {
        values.push(to);
        conditions.push(`cp.payment_date <= $${values.length}`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

    const result = await pool.query(
        `SELECT
            cp.customer_payment_id                    AS id,
            cp.payment_number                         AS "paymentNo",
            c.display_name                            AS "customerName",
            (SELECT GROUP_CONCAT(i.invoice_number ORDER BY i.invoice_id SEPARATOR ', ')
               FROM customer_payment_allocation a
               JOIN invoice i ON i.invoice_id = a.invoice_id
              WHERE a.customer_payment_id = cp.customer_payment_id) AS "invoiceNumber",
            DATE_FORMAT(cp.payment_date, '%Y-%m-%d')  AS "paymentDate",
            cp.payment_method                         AS method,
            cp.amount_received                        AS amount,
            cp.payment_status                         AS status
           FROM customer_payment cp
           LEFT JOIN customer c
             ON c.customer_id = cp.customer_id
          ${where}
          ORDER BY cp.payment_date DESC, cp.customer_payment_id DESC`,
        values
    );

    return result.rows;
};

// ---------------------------------------------------------------
// Single payment: header + customer + its invoice allocations
// ---------------------------------------------------------------
const getByIdWithRelations = async (id) => {
    const isNumericId = /^\d+$/.test(String(id));

    const headerResult = await pool.query(
        `SELECT
            cp.*,
            c.display_name  AS customer_name,
            c.gstin         AS customer_gstin,
            c.email         AS customer_email,
            c.primary_phone AS customer_phone,
            CONCAT_WS(' ', c.primary_contact_first_name, c.primary_contact_last_name) AS customer_poc,
            DATE_FORMAT(cp.payment_date, '%d/%m/%Y')    AS payment_date_display,
            DATE_FORMAT(cp.settlement_date, '%d/%m/%Y') AS settlement_date_display,
            TIME_FORMAT(cp.payment_time, '%h:%i %p')    AS payment_time_display
           FROM customer_payment cp
           LEFT JOIN customer c ON c.customer_id = cp.customer_id
          WHERE ${isNumericId ? "cp.customer_payment_id = $1" : "cp.payment_number = $1"}
          LIMIT 1`,
        [id]
    );

    const payment = headerResult.rows[0];
    if (!payment) return null;

    const allocResult = await pool.query(
        `SELECT
            a.customer_payment_allocation_id,
            a.invoice_id,
            a.applied_amount,
            i.invoice_number,
            i.sales_order_number,
            i.billing_address,
            i.shipping_address,
            i.total_amount   AS invoice_amount,
            i.amount_paid    AS invoice_amount_paid,
            i.balance_amount AS invoice_balance,
            i.payment_status AS invoice_status,
            DATE_FORMAT(i.invoice_date, '%d/%m/%Y') AS invoice_date_display,
            DATE_FORMAT(i.due_date, '%d/%m/%Y')     AS due_date_display,
            DATE_FORMAT(so.sale_date, '%d/%m/%Y')   AS order_date_display,
            DATEDIFF(i.due_date, i.invoice_date)    AS payment_days
           FROM customer_payment_allocation a
           JOIN invoice i           ON i.invoice_id = a.invoice_id
           LEFT JOIN sales_order so ON so.sales_order_id = i.sales_order_id
          WHERE a.customer_payment_id = $1
          ORDER BY a.customer_payment_allocation_id`,
        [payment.customer_payment_id]
    );

    return { ...payment, allocations: allocResult.rows };
};

// ---------------------------------------------------------------
// Create payment + allocations (+ invoice updates) in ONE transaction.
// payment_number (PAY-000001) is built from the AUTO_INCREMENT id.
// ---------------------------------------------------------------
const create = async (data, allocations) => {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        // payment_number is UNIQUE NOT NULL, so insert a temporary value first.
        const tmp = `TMP-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

        const inserted = await client.query(
            `INSERT INTO customer_payment (
                payment_number, customer_id, payment_date, payment_time,
                payment_method, transaction_reference, utr_number,
                bank_account, currency, amount_received, settlement_date,
                payment_status, recorded_by, remarks
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
            RETURNING customer_payment_id`,
            [
                tmp,
                data.customer_id,
                data.payment_date,
                data.payment_time,
                data.payment_method,
                data.transaction_reference,
                data.utr_number,
                data.bank_account,
                data.currency,
                data.amount_received,
                data.settlement_date,
                data.payment_status,
                data.recorded_by,
                data.remarks,
            ]
        );

        const paymentId = inserted.rows[0].customer_payment_id;
        const paymentNumber = `PAY-${String(paymentId).padStart(6, "0")}`;

        await client.query(
            `UPDATE customer_payment SET payment_number = $1 WHERE customer_payment_id = $2`,
            [paymentNumber, paymentId]
        );

        for (const alloc of allocations) {
            // Lock the invoice so simultaneous payments cannot overspend it.
            const invResult = await client.query(
                `SELECT invoice_id, customer_id, total_amount, amount_paid, balance_amount
                   FROM public.invoice
                  WHERE invoice_id = $1
                  FOR UPDATE`,
                [alloc.invoice_id]
            );
            const invoice = invResult.rows[0];

            if (!invoice) {
                const err = new Error(`Invoice ${alloc.invoice_id} not found.`);
                err.statusCode = 404;
                throw err;
            }
            if (String(invoice.customer_id) !== String(data.customer_id)) {
                const err = new Error("Invoice does not belong to this customer.");
                err.statusCode = 400;
                throw err;
            }

            const balance = Number(invoice.balance_amount) || 0;
            if (alloc.applied_amount > balance) {
                const err = new Error(
                    `Applied amount exceeds the invoice balance of ${balance.toFixed(2)}.`
                );
                err.statusCode = 400;
                throw err;
            }

            await client.query(
                `INSERT INTO customer_payment_allocation
                    (customer_payment_id, invoice_id, applied_amount, remarks)
                 VALUES ($1, $2, $3, $4)`,
                [paymentId, alloc.invoice_id, alloc.applied_amount, alloc.remarks || null]
            );

            // Only received money reduces the invoice balance.
            if (data.payment_status === "Completed") {
                const newPaid = (Number(invoice.amount_paid) || 0) + alloc.applied_amount;
                const newBalance = Math.max(Number(invoice.total_amount) - newPaid, 0);

                await client.query(
                    `UPDATE public.invoice
                        SET amount_paid = $1, balance_amount = $2, payment_status = $3
                      WHERE invoice_id = $4`,
                    [newPaid, newBalance, newBalance <= 0 ? "PAID" : "PARTIALLY_PAID", alloc.invoice_id]
                );
            }
        }

        await client.query("COMMIT");
        return paymentId;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

module.exports = { getAll, getByIdWithRelations, create };