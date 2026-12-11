const pool = require('../../config/database');
const inventoryService = require('../inventory/inventory.service');

function calculateBoardSize(
    BXL,
    BXW,
    BXH,
    QTY = 1,
    P = 5,
    topGsm = 145,
    linerGsm = 120,
    fluteGsm = 120,
    fluteFactor = 1.5,
    paperType = 'NS',
    maxDeckle = 128,
    maxCutting = 175,
    TA = 2,
    GA = 5,
    topBf = 18,
    linerBf = 18,
    fluteBf = 18
) {
    // =========================================================
    // 1. Convert / validate input
    // =========================================================

    const L = Number(BXL);
    const W = Number(BXW);
    const H = Number(BXH);
    const quantity = Number(QTY);
    const ply = Number(P);

    if (
        !Number.isFinite(L) ||
        !Number.isFinite(W) ||
        !Number.isFinite(H) ||
        L <= 0 ||
        W <= 0 ||
        H <= 0
    ) {
        return {
            success: false,
            error: "BXL, BXW and BXH must be positive numbers."
        };
    }

    if (
        !Number.isFinite(quantity) ||
        quantity <= 0
    ) {
        return {
            success: false,
            error: "QTY must be greater than 0."
        };
    }

    // =========================================================
    // 2. SUDO DIMENSIONS
    // =========================================================

    const SBW = W + H;

    const SBL = 2 * (L + W);

    // =========================================================
    // 3. ALTERNATE DIMENSIONS
    // =========================================================

    const ABW = L + W;

    const ABL = 2 * (W + H);

    // =========================================================
    // 4. HELPER FUNCTIONS
    // =========================================================

    function round(value) {
        return Number(value.toFixed(1));
    }

    /**
     * Number of ups that can physically fit.
     *
     * IMPORTANT:
     * Allowance is removed BEFORE calculating UPS.
     *
     * Example:
     *
     * MAX DECKLE = 128
     * TA = 2
     * SBW = 53
     *
     * UPS = floor((128 - 2) / 53)
     *     = floor(126 / 53)
     *     = 2
     */
    function getUps(limit, dimension, allowance = 0) {
        if (dimension <= 0) {
            return 0;
        }

        const availableSpace =
            limit - allowance;

        if (availableSpace < dimension) {
            return 0;
        }

        return Math.floor(
            availableSpace / dimension
        );
    }

    /**
     * Whole-number paper quantity.
     */
    function calculatePapers(
        boxQuantity,
        boxesPerBoard,
        piecesPerBox = 1
    ) {
        if (boxesPerBoard <= 0) {
            return 0;
        }

        const totalBoardPieces =
            boxQuantity * piecesPerBox;

        return Math.ceil(
            totalBoardPieces / boxesPerBoard
        );
    }

    /**
     * 2-ply calculation.
     *
     * Based on the ply type:
     * 3-ply -> 1 two-ply per paper
     * 5-ply -> 2 two-ply per paper
     * 7-ply -> 3 two-ply per paper
     */
    function calculateTwoPly(papers, ply) {
        return papers * Math.floor((ply - 1) / 2);
    }

    function makeResult(bestScenario) {
        const boardArea = bestScenario.boardWidth * bestScenario.boardLength;
        const boardAreaM2 = boardArea / 10000;
        const linerFlutePairs = (ply - 1) / 2;

        const topWt = boardAreaM2 * topGsm;
        const linerWt = boardAreaM2 * linerGsm * linerFlutePairs;
        const fluteWt = boardAreaM2 * fluteGsm * fluteFactor * linerFlutePairs;

        const boardWeightKg = (topWt + linerWt + fluteWt) / 1000;
        const boxWeightKg = boardWeightKg * bestScenario.piecesPerBox;
        const grossWeightKg = boxWeightKg * 1.05; // 5% variation
        const netWeightKg = grossWeightKg * 0.95; // 5% reduction

        const papers = Math.ceil((quantity * bestScenario.piecesPerBox) / bestScenario.boxesPerBoard);

        const boxArea = (2 * ((L * W) + (L * H) + (W * H))) + (W * W);
        const areaBoxCount = Math.floor(boardArea / boxArea);

        // Calculate total required weights
        const ROUND_DECIMALS = 5;
        const roundTo = (v) => {
            const f = Math.pow(10, ROUND_DECIMALS);
            return Math.round(v * f) / f;
        };

        const boardSizeValue = bestScenario.boardWidth * bestScenario.boardLength; // L x W
        const pairs = Math.max(Math.floor((ply - 1) / 2), 1); // 3->1, 5->2, 7->3

        const calcRequired = (gsm, multiplier) => {
            const total = boardSizeValue * gsm * multiplier;
            const newTotal = roundTo(total / 10000000);
            const required = newTotal * quantity * 1.05;
            return Math.ceil(Number(required.toFixed(6)));
        };

        const reqTopWt = calcRequired(topGsm, 1);
        const reqLinerWt = calcRequired(linerGsm, pairs);
        const reqFluteWt = calcRequired(fluteGsm, fluteFactor * pairs);

        const deckle = round(bestScenario.boardWidth);

        // Calculate Board Factor (BF)
        let calculatedBf = 0;
        if (ply === 2) {
            // For 2-ply, linerFlutePairs is 0.5, so 1 top + 1 flute
            calculatedBf = ((topGsm * topBf) + (fluteGsm * fluteBf)) / 1000;
        } else {
            calculatedBf = ((topGsm * topBf) + (linerGsm * linerBf * linerFlutePairs) + (fluteGsm * fluteBf * 0.5 * linerFlutePairs)) / 1000;
        }

        // Layers to look up in inventory (the controller does the lookup)
        const materialLayers = [
            { role: 'Top', gsm: topGsm, bf: topBf, requiredWeight: reqTopWt },
            { role: 'Flute', gsm: fluteGsm, bf: fluteBf, requiredWeight: reqFluteWt },
        ];
        if (ply > 2) {
            materialLayers.push({ role: 'Liner', gsm: linerGsm, bf: linerBf, requiredWeight: reqLinerWt });
        }


        return {
            success: true,
            scenario: bestScenario.scenario,
            mode: bestScenario.mode,
            orientation: bestScenario.orientation,
            box: { length: L, width: W, height: H },
            sudoSize: { width: round(SBW), length: round(SBL) },
            alternateSize: { width: round(ABW), length: round(ABL) },
            widthUps: bestScenario.widthUps,
            lengthUps: bestScenario.lengthUps,
            ups: bestScenario.boxesPerBoard,
            boxCountByArea: areaBoxCount,
            pieces: bestScenario.piecesPerBox,
            boardWidth: round(bestScenario.boardWidth),
            boardLength: round(bestScenario.boardLength),
            boardSize: [round(bestScenario.boardWidth), round(bestScenario.boardLength)],
            papers: papers,
            twoPly: calculateTwoPly(papers, ply),
            quantity: quantity,
            ply,
            weight: {
                boardWeightKg: Number(boardWeightKg.toFixed(4)),
                boxWeightKg: Number(boxWeightKg.toFixed(4)),
                grossWeightKg: Number(grossWeightKg.toFixed(4)),
                netWeightKg: Number(netWeightKg.toFixed(4)),
                topGsm, linerGsm, fluteGsm, fluteFactor
            },
            boardFactor: Number(calculatedBf.toFixed(2)),
            materialLayers,
            reason: bestScenario.reason
        };
    }

    const scenarios = [];

    // =========================================================
    // SCENARIO 1: STANDARD
    // =========================================================
    const wUpsStd = getUps(maxDeckle, SBW, TA);
    const lUpsStd = getUps(maxCutting, SBL, GA);
    if (wUpsStd >= 1 && lUpsStd >= 1) {
        scenarios.push({
            scenario: 1,
            orientation: "STANDARD",
            mode: wUpsStd * lUpsStd > 1 ? "MULTIPLE_BOX" : "NO_JOINT",
            widthUps: wUpsStd,
            lengthUps: lUpsStd,
            boxesPerBoard: wUpsStd * lUpsStd,
            piecesPerBox: 1,
            boardWidth: (wUpsStd * SBW) + TA,
            boardLength: (lUpsStd * SBL) + GA,
            reason: "Standard orientation fits."
        });
    }

    // =========================================================
    // SCENARIO 2/4: ALTERNATE
    // =========================================================
    const wUpsAlt = getUps(maxDeckle, ABW, TA);
    const lUpsAlt = getUps(maxCutting, ABL, GA);
    if (wUpsAlt >= 1 && lUpsAlt >= 1) {
        scenarios.push({
            scenario: 2,
            orientation: "ALTERNATE",
            mode: wUpsAlt * lUpsAlt > 1 ? "MULTIPLE_BOX" : "JOINT_POSSIBLE",
            widthUps: wUpsAlt,
            lengthUps: lUpsAlt,
            boxesPerBoard: wUpsAlt * lUpsAlt,
            piecesPerBox: 1,
            boardWidth: (wUpsAlt * ABW) + TA,
            boardLength: (lUpsAlt * ABL) + GA,
            reason: "Alternate orientation fits."
        });
    }

    // =========================================================
    // SCENARIO 5: JOINT (2 pieces per box)
    // =========================================================
    const jointWidth = SBW + TA;
    const jointLength = (L + W) + GA + TA;
    if (jointWidth <= maxDeckle && jointLength <= maxCutting) {
        scenarios.push({
            scenario: 5,
            orientation: "STANDARD_JOINT",
            mode: "JOINT",
            widthUps: 1,
            lengthUps: 1,
            boxesPerBoard: 1,
            piecesPerBox: 2,
            boardWidth: jointWidth,
            boardLength: jointLength,
            reason: "Box is made of 2 board pieces joined."
        });
    }

    // =========================================================
    // SCENARIO 3: SPLIT BOARD
    // =========================================================
    const canSplitWidth = SBW > maxDeckle && SBW <= (2 * maxDeckle);
    const canSplitLength = SBL > maxCutting && SBL <= (2 * maxCutting);
    if (canSplitWidth || canSplitLength) {
        const splitWidthPieces = canSplitWidth ? 2 : 1;
        const splitLengthPieces = canSplitLength ? 2 : 1;
        const splitBoardWidth = canSplitWidth ? (SBW / 2) + TA : SBW + TA;
        const splitBoardLength = canSplitLength ? (SBL / 2) + GA : SBL + GA;

        if (splitBoardWidth <= maxDeckle && splitBoardLength <= maxCutting) {
            scenarios.push({
                scenario: 3,
                orientation: "STANDARD_SPLIT",
                mode: "MULTI_BOARD",
                widthUps: 1,
                lengthUps: 1,
                boxesPerBoard: 1,
                piecesPerBox: splitWidthPieces * splitLengthPieces,
                boardWidth: splitBoardWidth,
                boardLength: splitBoardLength,
                reason: "Board split to fit machine limits."
            });
        }
    }

    // =========================================================
    // SELECT BEST SCENARIO
    // =========================================================
    if (scenarios.length > 0) {
        // Sort criteria:
        // 1. Max boxesPerBoard (we want max yield)
        // 2. Min piecesPerBox (we want 1-piece boxes ideally)
        // 3. Min boardArea (least waste)
        scenarios.sort((a, b) => {
            // 1. MORE BOXES PER BOARD = HIGHER PRIORITY
            if (a.boxesPerBoard !== b.boxesPerBoard) {
                return b.boxesPerBoard - a.boxesPerBoard; // DESC
            }

            // 2. FEWER PIECES PER BOX = SECOND PRIORITY
            if (a.piecesPerBox !== b.piecesPerBox) {
                return a.piecesPerBox - b.piecesPerBox; // ASC
            }

            // 3. SMALLER BOARD AREA = THIRD PRIORITY
            const areaA = a.boardWidth * a.boardLength;
            const areaB = b.boardWidth * b.boardLength;
            return areaA - areaB; // ASC (less area = better if yield is same)
        });

        return makeResult(scenarios[0]);
    }

    // =========================================================
    // NO SOLUTION
    // =========================================================

    return {
        success: false,
        error: "Cannot calculate a board size within the configured machine limits.",
        box: { length: L, width: W, height: H },
        sudoSize: { width: round(SBW), length: round(SBL) },
        alternateSize: { width: round(ABW), length: round(ABL) },
        machineLimits: { maxDeckle, maxCutting }
    };
}

async function createQuote(data) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        // Get next quote id for formatting
        const countRes = await client.query('SELECT COALESCE(MAX(quote_id), 0) + 1 as next_id FROM quote');
        const nextId = countRes.rows[0].next_id;
        const quoteNumber = `Q-${String(nextId).padStart(6, '0')}`;

        // Insert into quote
        const quoteInsertQuery = `
            INSERT INTO quote (
                customer_id, quote_date, expiry_date, sales_man, project_name, reference_no,
                created_at, created_by, quote_number, is_draft
            )
            VALUES (
                $1,
                COALESCE($6, CURDATE()),
                COALESCE($7, DATE_ADD(CURDATE(), INTERVAL 30 DAY)),
                $2, $3, $4, NOW(), 1, $5, $8
            )
            RETURNING quote_id
        `;

        // Mock sales_man to 1 if not provided (Manoj Kumar in UI)
        const quoteValues = [
            data.customerId,
            data.salesMan || 1,
            data.projectName || '',
            data.referenceNo || '',
            quoteNumber,
            data.quoteDate || null,
            data.expiryDate || null,
            data.status === 'Draft'
        ];

        const quoteRes = await client.query(quoteInsertQuery, quoteValues);
        const quoteId = quoteRes.rows[0].quote_id;

        // Insert into quote_item
        if (data.items && data.items.length > 0) {
            const item = data.items[0];

            // Material Availability rows sent by the frontend.
            const materials = Array.isArray(item.materialAvailability)
                ? item.materialAvailability
                : [];

            // Existing columns support one material per quote item.
            const material = materials[0] || {};

            const itemInsertQuery = `
                    INSERT INTO quote_item (
                        quote_id,
                        box_length,
                        box_width,
                        box_height,
                        quantity,
                        board_size,
                        bf,
                        box_weight,
                        total_weight,
                        ply_type,
                        top_gsm,
                        liner_gsm,
                        top_paper_number,
                        two_ply_number,
                        flute_gsm,
                        box_type,
                        paper_type,
                        box_size,
                        box_spec,
                        box_description,
                        pro_item_code,
                        pro_item_name,
                        pro_req_quantity,
                        pro_item_unit,
                        top_bf,
                        liner_bf,
                        flut_bf,
                        created_at
                    )
                    VALUES (
                        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
                        $11, $12, $13, $14, $15, $16, $17, $18,
                        $19, $20, $21, $22, $23, $24, $25, $26, $27, NOW()
                    )
                `;

            const itemValues = [
                quoteId,
                item.length,
                item.width,
                item.height,
                item.quantity,
                item.boardSize || '',
                item.bf ?? item.boardFactor ?? null,
                item.boxWeight || 0,
                item.totalWeight || 0,
                item.plyType || 3,
                item.topGsm || 0,
                item.linerGsm || 0,

                // These match the SQL column order
                item.topPaperNumber ?? null,
                item.twoPlyNumber ?? null,

                item.fluteGsm || 0,
                item.boxType || '',
                item.paperType || '',
                item.boxSize || '',
                item.itemName || '',
                item.itemDescription || '',

                // Material Availability
                material.itemCode || null,
                material.itemName || null,
                Number(material.requiredWeight) || 0,
                material.unit || material.itemUnit || 'KG',
                item.topBf || null,
                item.linerBf || null,
                item.fluteBf || null
            ];

            await client.query(itemInsertQuery, itemValues);
        }


        await client.query('COMMIT');
        return { quoteId };
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
}

async function getAllQuotes() {
    const client = await pool.connect();
    try {
        const query = `
            SELECT 
                q.quote_id as id,
                DATE_FORMAT(q.quote_date, '%d/%m/%Y') as date,
                q.quote_number as "quoteNo",
                c.display_name as "customerName",
                MAX(qi.box_spec) as "boxSpec",
                SUM(qi.quantity) as quantity,
                SUM(qi.total_weight) as "totalWeight",
                CASE
                    WHEN EXISTS (
                        SELECT 1
                        FROM sales_order so
                        JOIN invoice i ON i.sales_order_id = so.sales_order_id
                        WHERE so.quote_id = q.quote_id
                    ) THEN 'Invoice'
                    WHEN EXISTS (
                        SELECT 1 FROM sales_order so
                        WHERE so.quote_id = q.quote_id
                    ) THEN 'Accepted'
                    WHEN q.is_draft THEN 'Draft'
                    WHEN q.expiry_date < CURRENT_DATE THEN 'Expired'
                    ELSE 'Pending Approval'
                END as status
            FROM quote q
            LEFT JOIN customer c ON q.customer_id = c.customer_id
            LEFT JOIN quote_item qi ON q.quote_id = qi.quote_id
            GROUP BY q.quote_id, q.quote_date, q.expiry_date, q.quote_number, c.display_name, q.created_at
            ORDER BY q.created_at DESC
        `;
        const res = await client.query(query);

        // Calculate amount dynamically as we did in frontend (total_weight * 50) + 18% GST
        const quotes = res.rows.map(row => {
            const weight = parseFloat(row.totalWeight) || 0;
            const amount = (weight * 50 * 1.18).toFixed(2);
            return {
                ...row,
                amount: new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(amount).replace('₹', '').trim()
            };
        });

        return quotes;
    } finally {
        client.release();
    }
}

async function getQuoteById(id) {
    const client = await pool.connect();
    try {
        const query = `
            SELECT 
                q.quote_id as id,
                DATE_FORMAT(q.quote_date, '%d/%m/%Y') as date,
                q.quote_number as "quoteNo",
                c.display_name as "customerName",
                CONCAT_WS(', ', ba.street_1, ba.street_2, ba.city, ba.state, ba.zip_code) as "billingAddress",
                CONCAT_WS(', ', sa.street_1, sa.street_2, sa.city, sa.state, sa.zip_code) as "shippingAddress",
                c.gstin as "gstin",
                CONCAT_WS(' ', c.primary_contact_first_name, c.primary_contact_last_name) as "poc",
                c.display_name as "customerName",
                c.customer_code as "customerCode",
                c.email as "email",
                c.primary_phone as "phone",
                q.sales_man as "salesperson",
                DATE_FORMAT(q.expiry_date, '%d/%m/%Y') as "expectedShipment",
                qi.quantity as quantity,
                qi.total_weight as "totalWeight",
                qi.box_length as "boxLength",
                qi.box_width as "boxWidth",
                qi.box_height as "boxHeight",
                qi.ply_type as "plyType",
                qi.top_gsm as "topGsm",
                qi.liner_gsm as "linerGsm",
                qi.top_paper_number as "topPaperNumber",
                qi.two_ply_number as "twoPlyNumber",
                qi.flute_gsm as "fluteGsm",
                qi.board_size as "boardSize",
                qi.bf as bf,
                qi.box_type as "boxType",
                qi.paper_type as "paperType",
                qi.box_size as "boxSize",
                qi.box_spec as "boxSpec",
                qi.box_description as "boxDescription",
                qi.pro_item_code AS "proItemCode",
                qi.pro_item_name AS "proItemName",
                qi.pro_req_quantity AS "proReqQuantity",
                qi.pro_item_unit AS "proItemUnit",
                q.customer_id   as "customerId",
                q.reference_no  as "referenceNo",
                q.project_name  as "projectName",
                qi.box_weight   as "boxWeight",
                DATE_FORMAT(q.quote_date, '%Y-%m-%d')  as "quoteDateIso",
                DATE_FORMAT(q.expiry_date, '%Y-%m-%d') as "expiryDateIso",
                qi.top_bf       as "topBf",
                qi.liner_bf     as "linerBf",
                qi.flut_bf      as "fluteBf"
            FROM quote q
            LEFT JOIN customer c ON q.customer_id = c.customer_id
            LEFT JOIN customer_addresses ba ON c.customer_id = ba.customer_id AND ba.address_type = 'BILLING'
            LEFT JOIN customer_addresses sa ON c.customer_id = sa.customer_id AND sa.address_type = 'SHIPPING'
            LEFT JOIN quote_item qi ON q.quote_id = qi.quote_id
            WHERE q.quote_id = $1
        `;
        const res = await client.query(query, [id]);

        if (res.rows.length === 0) {
            return null;
        }

        const row = res.rows[0];
        const weight = parseFloat(row.totalWeight) || 0;
        const quantity = parseInt(row.quantity) || 1;
        const subTotal = (weight * 50).toFixed(2);
        const gst = (weight * 50 * 0.18).toFixed(2);
        const amount = (parseFloat(subTotal) + parseFloat(gst)).toFixed(2);
        const unitRate = (subTotal / quantity).toFixed(2);

        return {
            ...row,
            subTotal: new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2 }).format(subTotal),
            gst: new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2 }).format(gst),
            amount: new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(amount).replace('₹', '').trim(),
            unitRate: new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2 }).format(unitRate)
        };
    } finally {
        client.release();
    }
}
async function updateQuote(id, data) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        const quoteRes = await client.query(
            `UPDATE quote
                SET customer_id = $1, sales_man = $2, project_name = $3, reference_no = $4,
                    quote_date = COALESCE($5, quote_date),
                    expiry_date = COALESCE($6, expiry_date),
                    is_draft = $8
              WHERE quote_id = $7`,
            [
                data.customerId,
                data.salesMan || 1,
                data.projectName || '',
                data.referenceNo || '',
                data.quoteDate || null,
                data.expiryDate || null,
                id,
                data.status === 'Draft'
            ]
        );

        if (quoteRes.rowCount === 0) {
            await client.query('ROLLBACK');
            return null;
        }

        if (data.items && data.items.length > 0) {
            const item = data.items[0];
            await client.query(
                `UPDATE quote_item SET
                    box_length = $1, box_width = $2, box_height = $3, quantity = $4,
                    board_size = $5, bf = $6, box_weight = $7, total_weight = $8,
                    ply_type = $9, top_gsm = $10, liner_gsm = $11, top_paper_number = $12,
                    two_ply_number = $13, flute_gsm = $14, box_type = $15, paper_type = $16,
                    box_size = $17, box_spec = $18, box_description = $19,
                    top_bf = $20, liner_bf = $21, flut_bf = $22
                 WHERE quote_id = $23`,
                [
                    item.length, item.width, item.height, item.quantity,
                    item.boardSize || '', item.bf ?? item.boardFactor ?? null,
                    item.boxWeight || 0, item.totalWeight || 0,
                    item.plyType || 3, item.topGsm || 0, item.linerGsm || 0,
                    item.topPaperNumber ?? null, item.twoPlyNumber ?? null,
                    item.fluteGsm || 0, item.boxType || '', item.paperType || '',
                    item.boxSize || '', item.itemName || '', item.itemDescription || '',
                    item.topBf || null, item.linerBf || null, item.fluteBf || null,
                    id
                ]
            );
        }

        await client.query('COMMIT');
        return { quoteId: id };
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
}

// =====================================================
// STOCK CHECK FOR A SAVED QUOTE
// status: FULL | PARTIAL (nearest item needed) | UNAVAILABLE
// =====================================================
async function evaluateQuoteStock(quoteId) {
    const res = await pool.query(
        `SELECT EXISTS (SELECT 1 FROM sales_order so WHERE so.quote_id = q.quote_id) AS "stockDeducted",
                qi.box_length      AS "length",
                qi.box_width       AS "width",
                qi.box_height      AS "height",
                qi.quantity        AS "quantity",
                qi.ply_type        AS "plyType",
                qi.top_gsm         AS "topGsm",
                qi.liner_gsm       AS "linerGsm",
                qi.flute_gsm       AS "fluteGsm",
                qi.top_bf          AS "topBf",
                qi.liner_bf        AS "linerBf",
                qi.flut_bf         AS "fluteBf",
                qi.paper_type      AS "paperType"
         FROM quote q
         JOIN quote_item qi ON qi.quote_id = q.quote_id
         WHERE q.quote_id = $1`,
        [quoteId]
    );

    if (res.rows.length === 0) {
        const e = new Error('Quote not found');
        e.statusCode = 404;
        throw e;
    }

    const q = res.rows[0];

    // Stock was already deducted for this quote earlier
    if (q.stockDeducted) {
        return { status: 'FULL', alreadyDeducted: true, allocations: [], needByItem: {} };
    }

    const paper = q.paperType || 'NS';

    // Recalculate required kg per layer from the saved quote
    const calc = calculateBoardSize(
        q.length, q.width, q.height, q.quantity, Number(q.plyType) || 3,
        Number(q.topGsm), Number(q.linerGsm), Number(q.fluteGsm), 1.5, paper,
        undefined, undefined, undefined, undefined,
        Number(q.topBf) || 18, Number(q.linerBf) || 18, Number(q.fluteBf) || 18
    );

    if (!calc.success) {
        const e = new Error(calc.error || 'Could not calculate material requirement');
        e.statusCode = 400;
        throw e;
    }

    const layers = calc.materialLayers.map((l) => ({ ...l, paper }));
    const { materialAvailability, nearestAlternatives } =
        await inventoryService.matchMaterials(layers);

    // One allocation per layer: exact item, else nearest item, else nothing
    const allocations = layers.map((layer, i) => {
        const row = materialAvailability[i];
        const base = { role: layer.role, required: layer.requiredWeight };

        if (row && row.matchType === 'exact') {
            return {
                ...base, invItemId: row.invItemId, itemCode: row.itemCode,
                itemName: row.itemName, stock: row.totalWeight, substituted: false
            };
        }

        const alt = nearestAlternatives.find((a) => a.role === layer.role);
        if (alt) {
            return {
                ...base, invItemId: alt.invItemId, itemCode: alt.itemCode,
                itemName: alt.itemName, stock: alt.totalWeight, substituted: true
            };
        }

        return {
            ...base, invItemId: null, itemCode: '-',
            itemName: `No matching item for ${layer.role}`, stock: 0, substituted: false
        };
    });

    // Add up kg per inventory item (Top and Liner may use the same reel)
    const needByItem = {};
    allocations.forEach((a) => {
        if (a.invItemId) needByItem[a.invItemId] = (needByItem[a.invItemId] || 0) + a.required;
    });
    allocations.forEach((a) => {
        a.enough = Boolean(a.invItemId) && needByItem[a.invItemId] <= a.stock;
    });

    let status = 'FULL';
    if (allocations.some((a) => !a.enough)) status = 'UNAVAILABLE';
    else if (allocations.some((a) => a.substituted)) status = 'PARTIAL';

    return { status, alreadyDeducted: false, allocations, needByItem };
}

// =====================================================
// DEDUCT STOCK WHEN QUOTE IS CONVERTED TO SALES ORDER
// =====================================================
async function deductQuoteStock(quoteId, { allowSubstitute = false } = {}) {
    const fail = (msg, code) => { const e = new Error(msg); e.statusCode = code; return e; };

    const check = await evaluateQuoteStock(quoteId);

    if (check.alreadyDeducted) return { alreadyDeducted: true };

    if (check.status === 'UNAVAILABLE') {
        throw fail('Does not have stocks. Cannot convert to Sales Order.', 409);
    }
    if (check.status === 'PARTIAL' && !allowSubstitute) {
        throw fail('Exact material is not in stock. Confirmation is required to use the nearest item.', 409);
    }

    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        for (const [invItemId, kg] of Object.entries(check.needByItem)) {
            // Only deducts if enough stock is still there
            const r = await client.query(
                `UPDATE inventory_item
                    SET committed_stock = committed_stock + $1
                  WHERE inv_item_id = $2
                    AND (opening_stock - committed_stock) >= $1`,
                [kg, Number(invItemId)]
            );
            if (r.rowCount === 0) throw fail('Does not have stocks. Stock changed, please try again.', 409);
        }

        await client.query('COMMIT');
        return { deducted: check.needByItem, status: check.status };
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
}


module.exports = {
    calculateBoardSize,
    createQuote,
    updateQuote,
    getAllQuotes,
    getQuoteById,
    evaluateQuoteStock,
    deductQuoteStock
};