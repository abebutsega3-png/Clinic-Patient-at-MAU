import prisma from '../db/db.js';

const units = [
  'Card Room',
  'Examination Room',
  'Emergency Room',
  'Clinic Head',
  'Laboratory',
  'Dispensary',
  'Other',
];

const categories = [
  'Missing / Delayed Folder',
  'Patient Card / Diagnosis',
  'Queue / Routing',
  'General / Operational',
];

const priorities = ['Normal', 'Urgent'];
const statuses = ['Open', 'In Review', 'Resolved'];
const trim = (value, limit) => (typeof value === 'string' ? value.trim().slice(0, limit) : '');

const positiveInteger = (value, fallback, maximum = Number.MAX_SAFE_INTEGER) => {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= maximum ? parsed : null;
};

const serializeFeedback = (record) => ({
  id: record.id,
  sender_unit: record.senderUnit,
  target_unit: record.targetUnit,
  category: record.category,
  priority: record.priority,
  status: record.status,
  student_ref: record.studentRef || '',
  message: record.message,
  response_note: record.responseNote || '',
  resolved_by: record.resolvedBy || '',
  created_at: record.createdAt,
  updated_at: record.updatedAt,
  resolved_at: record.resolvedAt,
});

const emitFeedbackEvent = (req, event, record) => {
  const io = req.app?.get?.('io');
  if (!io || typeof io.emit !== 'function') return;
  io.emit(event, { id: record.id, status: record.status });
};

export const getCardRoomFeedbackList = async (req, res) => {
  const status = trim(req.query?.status, 30) || 'all';
  const unit = trim(req.query?.unit, 80) || 'all';
  const category = trim(req.query?.category, 60) || 'all';
  const search = trim(req.query?.search, 160);
  const page = positiveInteger(req.query?.page, 1);
  const limit = positiveInteger(req.query?.limit, 50, 100);

  if ((status !== 'all' && !statuses.includes(status)) ||
      (unit !== 'all' && !units.includes(unit)) ||
      (category !== 'all' && !categories.includes(category))) {
    return res.status(400).json({ success: false, message: 'One or more feedback filters are invalid.' });
  }
  if (page === null || limit === null) {
    return res.status(400).json({
      success: false,
      message: 'Page and limit must be positive whole numbers; limit cannot exceed 100.',
    });
  }

  const filters = [];
  if (unit !== 'all') filters.push({ OR: [{ senderUnit: unit }, { targetUnit: unit }] });
  if (category !== 'all') filters.push({ category });
  if (search) {
    filters.push({
      OR: [
        { message: { contains: search, mode: 'insensitive' } },
        { responseNote: { contains: search, mode: 'insensitive' } },
        { studentRef: { contains: search, mode: 'insensitive' } },
        { senderUnit: { contains: search, mode: 'insensitive' } },
      ],
    });
  }
  const summaryWhere = filters.length ? { AND: filters } : {};
  const where = {
    ...summaryWhere,
    ...(status === 'all' ? {} : { status }),
  };

  try {
    const [records, total, openCount, inReviewCount, resolvedCount, urgentOpenCount] =
      await Promise.all([
        prisma.cardRoomFeedback.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * limit,
          take: limit,
        }),
        prisma.cardRoomFeedback.count({ where }),
        prisma.cardRoomFeedback.count({ where: { ...summaryWhere, status: 'Open' } }),
        prisma.cardRoomFeedback.count({ where: { ...summaryWhere, status: 'In Review' } }),
        prisma.cardRoomFeedback.count({ where: { ...summaryWhere, status: 'Resolved' } }),
        prisma.cardRoomFeedback.count({
          where: { ...summaryWhere, status: 'Open', priority: 'Urgent' },
        }),
      ]);

    return res.status(200).json({
      success: true,
      data: {
        summary: { openCount, inReviewCount, resolvedCount, urgentOpenCount },
        records: records.map(serializeFeedback),
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error) {
    console.error('Failed to load Card Room feedback:', error);
    return res.status(500).json({ success: false, message: 'Unable to load Card Room feedback.' });
  }
};

export const createCardRoomFeedback = async (req, res) => {
  const input = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
    ? req.body
    : {};
  const senderUnit = trim(input.sender_unit, 80);
  const targetUnit = trim(input.target_unit, 80);
  const category = trim(input.category, 60);
  const priority = trim(input.priority, 20) || 'Normal';
  const studentRef = trim(input.student_ref, 120);
  const message = trim(input.message, 5000);

  if (!units.includes(senderUnit) || !units.includes(targetUnit) || senderUnit === targetUnit) {
    return res.status(400).json({ success: false, message: 'Select valid, different sender and target units.' });
  }
  if (!categories.includes(category)) {
    return res.status(400).json({ success: false, message: 'Select a valid feedback category.' });
  }
  if (!priorities.includes(priority)) {
    return res.status(400).json({ success: false, message: 'Select a valid feedback priority.' });
  }
  if (!message) {
    return res.status(400).json({ success: false, message: 'Enter a message before submitting feedback.' });
  }
  if (typeof input.message !== 'string' || input.message.length > 5000) {
    return res.status(400).json({ success: false, message: 'Message must be 5,000 characters or fewer.' });
  }
  if (typeof input.student_ref !== 'undefined' &&
      (typeof input.student_ref !== 'string' || input.student_ref.length > 120)) {
    return res.status(400).json({ success: false, message: 'Student or queue reference must be 120 characters or fewer.' });
  }

  try {
    const record = await prisma.cardRoomFeedback.create({
      data: { senderUnit, targetUnit, category, priority, studentRef: studentRef || null, message },
    });
    emitFeedbackEvent(req, 'feedback:created', record);
    return res.status(201).json({ success: true, data: serializeFeedback(record) });
  } catch (error) {
    console.error('Failed to create Card Room feedback:', error);
    return res.status(500).json({ success: false, message: 'Unable to create Card Room feedback.' });
  }
};

export const respondAndUpdateFeedbackStatus = async (req, res) => {
  const id = positiveInteger(req.params?.id, null);
  const status = trim(req.body?.status, 30);
  const responseNote = trim(req.body?.response_note, 5000);

  if (id === null) {
    return res.status(400).json({ success: false, message: 'Feedback reference is invalid.' });
  }
  if (!['In Review', 'Resolved'].includes(status)) {
    return res.status(400).json({ success: false, message: 'Select In Review or Resolved as the feedback status.' });
  }
  if (typeof req.body?.response_note !== 'string' || !responseNote) {
    return res.status(400).json({ success: false, message: 'Enter a response note before updating feedback.' });
  }
  if (req.body.response_note.length > 5000) {
    return res.status(400).json({ success: false, message: 'Response note must be 5,000 characters or fewer.' });
  }

  try {
    const existing = await prisma.cardRoomFeedback.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Feedback item not found.' });
    }

    const record = await prisma.cardRoomFeedback.update({
      where: { id },
      data: {
        status,
        responseNote,
        resolvedBy: status === 'Resolved'
          ? trim(req.user?.name, 120) || trim(req.user?.username, 120) || 'Card Room staff'
          : null,
        resolvedAt: status === 'Resolved' ? new Date() : null,
      },
    });
    emitFeedbackEvent(req, 'feedback:updated', record);
    return res.status(200).json({ success: true, data: serializeFeedback(record) });
  } catch (error) {
    console.error('Failed to update Card Room feedback:', error);
    return res.status(500).json({ success: false, message: 'Unable to update Card Room feedback.' });
  }
};
