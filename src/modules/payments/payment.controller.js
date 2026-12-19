const service = require("./payment.service");

const sendError = (res, error) => {
    console.error("Payment API error:", error);

    const status = error.statusCode || (error.code === "23505" ? 409 : 500);

    res.status(status).json({
        success: false,
        message:
            status === 500 ? "Failed to process payment request." : error.message,
        ...(process.env.NODE_ENV !== "production" ? { detail: error.message } : {}),
    });
};

// GET /api/v1/payments?search=&status=&method=&from=&to=  -> plain array
const getAll = async (req, res) => {
    try {
        const data = await service.list({
            search: req.query.search || "",
            status: req.query.status || "",
            method: req.query.method || "",
            from: req.query.from || "",
            to: req.query.to || "",
        });
        res.status(200).json(data);
    } catch (error) {
        sendError(res, error);
    }
};

// GET /api/v1/payments/:id  (payment_id or PAY-000268)
const getById = async (req, res) => {
    try {
        const data = await service.getById(req.params.id);

        if (!data) {
            return res.status(404).json({ success: false, message: "Payment not found." });
        }
        res.status(200).json(data);
    } catch (error) {
        sendError(res, error);
    }
};

// POST /api/v1/payments  { customer_id, amount_received, payment_method, allocations: [{ invoice_id, applied_amount }], ... }
const create = async (req, res) => {
    try {
        const data = await service.create(req.body || {});

        res.status(201).json({
            success: true,
            message: "Payment recorded successfully.",
            data,
        });
    } catch (error) {
        sendError(res, error);
    }
};

module.exports = { getAll, getById, create };