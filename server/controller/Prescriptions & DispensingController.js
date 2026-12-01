import prisma from '../db/db.js';

const isValidRecordId = (value) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 128;

const attachIdAliases = (record) => {
  if (!record || typeof record !== 'object') return record;
  const rawId = record.id ?? record._id;
  return rawId !== undefined ? { ...record, id: String(rawId), _id: String(rawId) } : record;
};

// @desc    Get all pending prescription orders for Dispensary Queue
// @route   GET /api/dispensary/pending-orders
export const getPendingOrders = async (req, res) => {
  try {
    const pendingRows = await prisma.prescriptionDispensing.findMany({
      where: { status: 'Pending' },
      orderBy: { createdAt: 'asc' },
    });
    const data = pendingRows.map(attachIdAliases);
    return res.status(200).json({ success: true, count: data.length, data });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};

// @desc    Dispense medicine & update prescription status
// @route   POST /api/dispensary/dispense/:id
export const dispensePrescription = async (req, res) => {
  try {
    const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
    if (!isValidRecordId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid prescription order ID' });
    }

    const pharmacistName =
      typeof req.body?.pharmacistName === 'string' && req.body.pharmacistName.trim()
        ? req.body.pharmacistName.trim()
        : 'Pharmacist';

    const existing = await prisma.prescriptionDispensing.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Prescription order not found' });
    }

    const updated = await prisma.prescriptionDispensing.update({
      where: { id },
      data: {
        status: 'Dispensed',
        dispensedBy: pharmacistName,
        dispensedAt: new Date(),
      },
    });

    return res.status(200).json({
      success: true,
      message: 'Medicine dispensed successfully and record updated.',
      data: attachIdAliases(updated),
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};

// @desc    Get history of all dispensed medicines
// @route   GET /api/dispensary/history
export const getDispensingHistory = async (req, res) => {
  try {
    const historyRows = await prisma.prescriptionDispensing.findMany({
      where: { status: 'Dispensed' },
      orderBy: { dispensedAt: 'desc' },
    });
    const data = historyRows.map(attachIdAliases);
    return res.status(200).json({ success: true, count: data.length, data });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};