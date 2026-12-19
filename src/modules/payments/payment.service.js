const repository = require("./payment.repository");

const STATUSES = ["Completed", "Pending", "Failed", "Reversed"];
const METHODS = ["Bank Transfer", "UPI", "Cheque"];

const httpError = (message, statusCode) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

const toNumber = (value) => Number(value) || 0;
const round2 = (n) => Math.round(n * 100) / 100;

// Match the dropdown spelling no matter how the status is stored.
const normalizeStatus = (s) =>
    STATUSES.find((x) => x.toLowerCase() === String(s || "").toLowerCase());

const formatListRow = (row) => ({
    ...row,
    amount: toNumber(row.amount),
    status: normalizeStatus(row.status) || row.status,
    invoiceNumber: row.invoiceNumber || "—",
});

const list = async (options = {}) => {
    const rows = await repository.getAll(options);
    return rows.map(formatListRow);
};

const getById = async (id) => {
    const p = await repository.getByIdWithRelations(id);
    if (!p) return null;

    const amount = toNumber(p.amount_received);
    const completed = normalizeStatus(p.payment_status) === "Completed";

    const allocations = p.allocations.map((a) => {
        const days = Number(a.payment_days);
        return {
            ...a,
            applied_amount: toNumber(a.applied_amount),
            invoice_amount: toNumber(a.invoice_amount),
            invoice_amount_paid: toNumber(a.invoice_amount_paid),
            invoice_balance: toNumber(a.invoice_balance),
            payment_terms:
                (days > 0 ? `Net ${days}` : "Due On Receipt") +
                (a.due_date_display ? ` (Due ${a.due_date_display})` : ""),
        };
    });

    const applied = round2(allocations.reduce((s, a) => s + a.applied_amount, 0));

    return {
        ...p,
        amount_received: amount,
        payment_status: normalizeStatus(p.payment_status) || p.payment_status,
        allocations,
        // First invoice, for the single-invoice cards on the details page
        invoice: allocations[0] || null,
        applied_amount: applied,
        unallocated_amount: round2(Math.max(amount - applied, 0)),
        received: completed,
    };
};

const create = async (body, recordedBy = null) => {
    const amount = Number(body.amount_received);
    const method = METHODS.find(
        (m) => m.toLowerCase() === String(body.payment_method || "").toLowerCase()
    );
    const status = normalizeStatus(body.payment_status || "Completed");
    const allocations = (Array.isArray(body.allocations) ? body.allocations : []).map((a) => ({
        invoice_id: a.invoice_id,
        applied_amount: Number(a.applied_amount),
        remarks: a.remarks,
    }));

    if (!body.customer_id) throw httpError("Customer ID is required.", 400);
    if (!(amount > 0)) throw httpError("Amount received must be greater than 0.", 400);
    if (!method) throw httpError(`Payment method must be one of: ${METHODS.join(", ")}.`, 400);
    if (!status) throw httpError(`Status must be one of: ${STATUSES.join(", ")}.`, 400);

    if (allocations.some((a) => !a.invoice_id || !(a.applied_amount > 0))) {
        throw httpError("Each allocation needs an invoice_id and an applied_amount above 0.", 400);
    }
    const ids = allocations.map((a) => String(a.invoice_id));
    if (new Set(ids).size !== ids.length) {
        throw httpError("The same invoice appears more than once in allocations.", 400);
    }
    const totalApplied = round2(allocations.reduce((s, a) => s + a.applied_amount, 0));
    if (totalApplied > amount) {
        throw httpError("Total applied amount cannot exceed the amount received.", 400);
    }

    const paymentId = await repository.create(
        {
            customer_id: body.customer_id,
            payment_date: body.payment_date || new Date().toISOString().slice(0, 10),
            payment_time: body.payment_time || null,
            payment_method: method,
            transaction_reference: body.transaction_reference || null,
            utr_number: body.utr_number || null,
            bank_account: body.bank_account || null,
            currency: body.currency || "INR",
            amount_received: amount,
            settlement_date: body.settlement_date || null,
            payment_status: status,
            recorded_by: recordedBy,
            remarks: body.remarks || null,
        },
        allocations
    );

    return getById(paymentId);
};

module.exports = { list, getById, create };