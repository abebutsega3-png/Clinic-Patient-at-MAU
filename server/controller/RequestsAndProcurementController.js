import prisma from '../db/db.js';

const attachIdAliases = (record) => {
  if (!record || typeof record !== 'object') return record;
  const rawId = record.id ?? record._id;
  return rawId !== undefined ? { ...record, id: String(rawId), _id: String(rawId) } : record;
};

const parseOptionalDate = (value, fieldName) => {
  if (value == null || value === '') return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`${fieldName} must be a valid date`);
  }
  return date;
};

export const buildProcurementRequestData = (payload) => {
  const leave = payload.leave && typeof payload.leave === 'object' ? payload.leave : {};
  const quantity = payload.quantity == null || payload.quantity === ''
    ? undefined
    : Number(payload.quantity);
  if (quantity !== undefined && !Number.isFinite(quantity)) {
    throw new Error('quantity must be a valid number');
  }

  return {
    department: payload.department,
    requesterName: payload.requesterName,
    requestType: payload.requestType,
    category: payload.category,
    itemName: payload.itemName,
    quantity,
    urgency: payload.urgency ?? leave.urgency,
    leaveType: payload.leaveType ?? leave.leaveType ?? leave.type,
    startDate: parseOptionalDate(payload.startDate ?? leave.startDate, 'startDate'),
    endDate: parseOptionalDate(payload.endDate ?? leave.endDate, 'endDate'),
    reason: payload.reason ?? leave.reason,
    status: payload.status,
  };
};

// Get requests for Card Room
export const getCardRoomRequests = async (req, res) => {
  try {
    const requests = await prisma.requestsAndProcurement.findMany({
      where: { department: 'Card Room' },
      orderBy: { createdAt: 'desc' },
    });
    return res.status(200).json(requests.map(attachIdAliases));
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

// Create a new request (Purchase or Leave)
export const createRequest = async (req, res) => {
  try {
    const payload = req.body && typeof req.body === 'object' ? { ...req.body } : {};
    const created = await prisma.requestsAndProcurement.create({
      data: buildProcurementRequestData(payload),
    });
    return res.status(201).json(attachIdAliases(created));
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
};