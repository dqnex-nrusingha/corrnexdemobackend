const express = require('express');
const router = express.Router();
const quoteController = require('./quote.controller');

router.post('/calculate-board', quoteController.calculateBoard);
router.post('/', quoteController.createQuote);
router.get('/', quoteController.getAllQuotes);
router.get('/:id', quoteController.getQuoteById);
router.put('/:id', quoteController.updateQuote);

router.get('/:id/stock-check', quoteController.checkQuoteStock);
router.post('/:id/deduct-stock', quoteController.deductQuoteStock);

module.exports = router;
