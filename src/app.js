const express = require('express');
const cors = require('cors');

// =====================================================
// ROUTES
// =====================================================

const customerRoutes =
    require('./modules/customer/customer.routes');

const vendorRoutes =
    require('./modules/vendor/vendor.routes');

const quoteRoutes =
    require('./modules/quote/quote.routes');

const salesOrderRoutes =
    require('./modules/sales_order/sales_order.routes');

const purchaseOrderRoutes = require(
    "./modules/purchase/purchaseOrder/purchase.routes"
);

const billRoutes = require("./modules/purchase/bill/bill.routes");

const inventoryRoutes = require("./modules/inventory/inventory.routes");

const machineRoutes =
    require('./modules/machine/machine.routes');

const machineUtilizationRoutes =
    require('./modules/machine/machineUtilization.routes');

const manufacturingOrderRoutes = require(
    "./modules/manufacturingOrder/manufacturingOrder.routes"
);
const invoiceRoutes = require('./modules/invoice/invoice.routes');

const authRoutes = require('./modules/auth/auth.routes');
const userRoutes = require('./modules/user/user.routes');

// =====================================================
// ERROR HANDLER
// =====================================================

const errorMiddleware =
    require('./middleware/error.middleware');

const app = express();



// =====================================================
// CORS
// =====================================================

app.use(cors({

    origin: true,   // Allow ALL origins (any Vercel, localhost, etc.)

    methods: [
        'GET',
        'POST',
        'PUT',
        'PATCH',
        'DELETE',
        'OPTIONS'
    ],

    allowedHeaders: [
        'Content-Type',
        'Authorization'
    ],

    credentials: true

}));

// =====================================================
// BODY PARSER
// =====================================================

app.use(
    express.json()
);

app.use(
    express.urlencoded({
        extended: true
    })
);

// =====================================================
// HEALTH CHECK
// =====================================================

app.get('/', (req, res) => {
    res.status(200).json({
        status: 'OK',
        message: 'CORNEX Backend is running!',
        timestamp: new Date().toISOString()
    });
});

app.get('/api/health', (req, res) => {
    res.status(200).json({
        status: 'OK',
        message: 'CORNEX Backend is healthy!',
        timestamp: new Date().toISOString()
    });
});

// =====================================================
// API ROUTES
// =====================================================

// -----------------------------------------------------
// CUSTOMER ROUTES
// -----------------------------------------------------

app.use(
    '/api/v1/customers',
    customerRoutes
);

app.use(
    '/api/v1/quotes',
    quoteRoutes
);

app.use(
    '/api/v1/sales-orders',
    salesOrderRoutes
);

app.use(
    "/api/v1/purchase-orders",
    purchaseOrderRoutes
);

app.use(
    "/api/v1/purchase/bills",
    billRoutes
);

// -----------------------------------------------------
// MACHINE ROUTES
// -----------------------------------------------------

app.use(
    '/api/v1/machines',
    machineRoutes
);

app.use(
    '/api/v1/machines',
    machineUtilizationRoutes
);

// -----------------------------------------------------
// INVENTORY ROUTES
// -----------------------------------------------------

app.use(
    '/api/v1/inventory',
    inventoryRoutes
);

// -----------------------------------------------------
// VENDOR ROUTES
// -----------------------------------------------------

app.use(
    '/api/v1/vendors',
    vendorRoutes
);

// -----------------------------------------------------
// MANUFACTURING ORDER ROUTES
// -----------------------------------------------------

app.use(
    "/api/v1/manufacturing-orders",
    manufacturingOrderRoutes
);

app.use('/api/v1/packages', require('./modules/supply_chain/package/package.routes'));
app.use('/api/v1/shipments', require('./modules/supply_chain/shipment/shipment.routes'));
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/users', userRoutes);

app.use('/api/v1/invoices', invoiceRoutes);

app.use("/api/v1/payments", require("./modules/payments/payment.routes"));

// =====================================================
// ERROR HANDLER
// =====================================================

app.use(
    errorMiddleware
);

module.exports = app;