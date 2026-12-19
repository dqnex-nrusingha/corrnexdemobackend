const express = require("express");

const controller = require("./payment.controller");

const router = express.Router();

// Record a payment against an invoice.
router.post("/", controller.create);

// List all payments (supports ?search= &status= &method= &from= &to=).
router.get("/", controller.getAll);

// Get one payment by ID or payment number.
router.get("/:id", controller.getById);

module.exports = router;