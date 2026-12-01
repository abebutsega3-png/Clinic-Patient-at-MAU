import prisma from '../db/db.js';

const isValidRecordId = (value) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 128;

const attachIdAliases = (record) => {
  if (!record || typeof record !== 'object') return record;
  const rawId = record.id ?? record._id;
  return rawId !== undefined ? { ...record, id: String(rawId), _id: String(rawId) } : record;
};

export const stockSummary = (quantity, unitPrice) => ({
  totalAmount: quantity * unitPrice,
  status: quantity === 0 ? 'Out of Stock' : quantity < 10 ? 'Low Stock' : 'Available',
});

// @desc    Get all stock inventory items
// @route   GET /api/inventory/stock
export const getStockList = async (req, res) => {
  try {
    const items = await prisma.dispensaryInventory.findMany({
      orderBy: { createdAt: 'desc' },
    });
    const formatted = items.map(attachIdAliases);
    return res.status(200).json({ success: true, count: formatted.length, data: formatted });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};

// @desc    Receive new stock via Model 19 (Goods Receiving)
// @route   POST /api/inventory/model19-receive
export const receiveModel19Stock = async (req, res) => {
  try {
    const {
      itemCode,
      itemDescription,
      uom,
      itemCategory,
      batchNo,
      quantity,
      unitPrice,
      expiryDate,
      model19Number,
      source,
    } = req.body || {};

    const parsedQty = quantity == null || quantity === '' ? 0 : Number(quantity);
    const parsedPrice = unitPrice == null || unitPrice === '' ? Number.NaN : Number(unitPrice);
    const parsedExpiry = expiryDate ? new Date(expiryDate) : null;

    if (!Number.isFinite(parsedQty) || !Number.isFinite(parsedPrice)) {
      return res.status(400).json({ success: false, error: 'Quantity and unit price must be valid numbers.' });
    }
    if (!parsedExpiry || Number.isNaN(parsedExpiry.getTime())) {
      return res.status(400).json({ success: false, error: 'A valid expiry date is required.' });
    }

    const createdItem = await prisma.dispensaryInventory.create({
      data: {
        ...(itemCode !== undefined ? { itemCode: String(itemCode).trim() } : {}),
        ...(itemDescription !== undefined ? { itemDescription: String(itemDescription).trim() } : {}),
        ...(uom !== undefined ? { uom: String(uom).trim() } : {}),
        ...(itemCategory !== undefined ? { itemCategory: String(itemCategory).trim() } : {}),
        ...(batchNo !== undefined ? { batchNo: String(batchNo).trim() } : {}),
        quantity: parsedQty,
        unitPrice: parsedPrice,
        expiryDate: parsedExpiry,
        ...stockSummary(parsedQty, parsedPrice),
        ...(model19Number !== undefined ? { model19Number: String(model19Number).trim() } : {}),
        ...(source !== undefined ? { source: String(source).trim() } : {}),
      },
    });

    return res.status(201).json({
      success: true,
      message: 'Stock received via Model 19 successfully',
      data: attachIdAliases(createdItem),
    });
  } catch (error) {
    return res.status(400).json({ success: false, error: error.message });
  }
};

// @desc    Issue stock items via Model 22
// @route   POST /api/inventory/model22-issue/:id
export const issueModel22Stock = async (req, res) => {
  try {
    const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
    if (!isValidRecordId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid inventory item ID.' });
    }

    const issueQty = Number(req.body?.issueQty);
    const model22Number = req.body?.model22Number;

    if (!Number.isFinite(issueQty) || issueQty <= 0) {
      return res.status(400).json({ success: false, message: 'Provide a valid issue quantity.' });
    }

    const item = await prisma.dispensaryInventory.findUnique({ where: { id } });
    if (!item) {
      return res.status(404).json({ success: false, message: 'Item not found in inventory' });
    }

    if (Number(item.quantity) < issueQty) {
      return res
        .status(400)
        .json({ success: false, message: 'Insufficient stock quantity to issue' });
    }

    const remainingQuantity = Number(item.quantity) - issueQty;
    const updatedItem = await prisma.dispensaryInventory.update({
      where: { id },
      data: {
        quantity: remainingQuantity,
        ...stockSummary(remainingQuantity, Number(item.unitPrice)),
        ...(model22Number !== undefined ? { model22Number: String(model22Number).trim() } : {}),
      },
    });

    return res.status(200).json({
      success: true,
      message: 'Stock issued via Model 22 successfully',
      data: attachIdAliases(updatedItem),
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};

// @desc    Get low stock & expiring item alerts
// @route   GET /api/inventory/alerts
export const getStockAlerts = async (req, res) => {
  try {
    const threeMonthsFromNow = new Date();
    threeMonthsFromNow.setDate(threeMonthsFromNow.getDate() + 90);

    const [lowStockRows, expiringSoonRows] = await Promise.all([
      prisma.dispensaryInventory.findMany({
        where: { quantity: { lte: 10 } },
      }),
      prisma.dispensaryInventory.findMany({
        where: { expiryDate: { lte: threeMonthsFromNow } },
      }),
    ]);

    const lowStock = lowStockRows.map(attachIdAliases);
    const expiringSoon = expiringSoonRows.map(attachIdAliases);

    return res.status(200).json({
      success: true,
      alerts: {
        lowStockCount: lowStock.length,
        lowStock,
        expiringSoonCount: expiringSoon.length,
        expiringSoon,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};