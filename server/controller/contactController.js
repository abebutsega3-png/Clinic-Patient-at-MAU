import prisma from '../db/db.js';
import { validateContactMessage } from '../utils/contactMessageValidation.js';

const contactMessageSelect = {
  id: true,
  fullName: true,
  studentId: true,
  email: true,
  phone: true,
  subject: true,
  message: true,
  status: true,
  createdAt: true,
  updatedAt: true,
};
const contactMessageListSelect = { ...contactMessageSelect, message: false };

const allowedStatuses = new Set(['NEW', 'READ', 'IN_PROGRESS', 'RESOLVED']);

const parsePositiveInteger = (value, fallback, maximum = Number.MAX_SAFE_INTEGER) => {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= maximum ? parsed : null;
};

export async function submitContactMessage(req, res) {
  const validated = validateContactMessage(req.body);
  if (!validated.valid) {
    return res.status(400).json({
      success: false,
      message: validated.errors[0],
      errors: validated.errors,
    });
  }

  try {
    await prisma.contactMessage.create({ data: validated.data });
    return res.status(201).json({
      success: true,
      message: 'Your message was sent to the clinic.',
    });
  } catch (error) {
    console.error('Failed to save contact message.', { code: error?.code || 'UNKNOWN' });
    return res.status(500).json({
      success: false,
      message: 'Unable to send your message right now. Please try again later.',
    });
  }
}

export async function listContactMessages(req, res) {
  const page = parsePositiveInteger(req.query.page, 1);
  const limit = parsePositiveInteger(req.query.limit, 20, 100);
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

  if (!page || !limit) {
    return res.status(400).json({
      success: false,
      message: 'Page and limit must be positive integers; limit cannot exceed 100.',
    });
  }
  if (status && !allowedStatuses.has(status)) {
    return res.status(400).json({ success: false, message: 'Choose a valid contact message status.' });
  }
  if (search.length > 120) {
    return res.status(400).json({ success: false, message: 'Search text must be 120 characters or fewer.' });
  }

  const where = {
    ...(status ? { status } : {}),
    ...(search
      ? {
          OR: [
            { fullName: { contains: search, mode: 'insensitive' } },
            { email: { contains: search, mode: 'insensitive' } },
            { subject: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  try {
    const [messages, total] = await Promise.all([
      prisma.contactMessage.findMany({
        where,
        select: contactMessageListSelect,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.contactMessage.count({ where }),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        messages,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error) {
    console.error('Failed to list contact messages.', { code: error?.code || 'UNKNOWN' });
    return res.status(500).json({ success: false, message: 'Unable to load contact messages.' });
  }
}

export async function getContactMessage(req, res) {
  const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  if (!id || id.length > 64) {
    return res.status(400).json({ success: false, message: 'Choose a valid contact message.' });
  }

  try {
    const message = await prisma.contactMessage.findUnique({
      where: { id },
      select: contactMessageSelect,
    });
    if (!message) {
      return res.status(404).json({ success: false, message: 'Contact message not found.' });
    }
    return res.status(200).json({ success: true, data: { message } });
  } catch (error) {
    console.error('Failed to load contact message.', { code: error?.code || 'UNKNOWN' });
    return res.status(500).json({ success: false, message: 'Unable to load contact message.' });
  }
}

export async function updateContactMessageStatus(req, res) {
  const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  const status = typeof req.body?.status === 'string' ? req.body.status.trim() : '';
  if (!id || id.length > 64) {
    return res.status(400).json({ success: false, message: 'Choose a valid contact message.' });
  }
  if (!allowedStatuses.has(status)) {
    return res.status(400).json({ success: false, message: 'Choose a valid contact message status.' });
  }

  try {
    const message = await prisma.contactMessage.update({
      where: { id },
      data: { status },
      select: contactMessageSelect,
    });
    return res.status(200).json({
      success: true,
      message: 'Contact message status updated.',
      data: { message },
    });
  } catch (error) {
    if (error?.code === 'P2025') {
      return res.status(404).json({ success: false, message: 'Contact message not found.' });
    }
    console.error('Failed to update contact message status.', { code: error?.code || 'UNKNOWN' });
    return res.status(500).json({ success: false, message: 'Unable to update contact message status.' });
  }
}
