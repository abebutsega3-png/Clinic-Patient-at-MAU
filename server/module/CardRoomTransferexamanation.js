import prisma from '../db/db.js';

const VALID_STATUSES = new Set(['SENT_TO_CARD_ROOM', 'RECEIVED_BY_CARD_ROOM']);

function normalizeDocuments(docs = {}) {
  const src = docs && typeof docs === 'object' ? docs : {};
  return {
    individualFolder: src.individualFolder !== undefined ? Boolean(src.individualFolder) : true,
    prescription: Boolean(src.prescription),
    labResult: Boolean(src.labResult),
  };
}

function normalizeSnapshot(snap = {}) {
  if (!snap || typeof snap !== 'object') {
    return {
      individualFolder: null,
      prescription: null,
      labResult: null,
    };
  }
  return {
    individualFolder: snap.individualFolder ?? null,
    prescription: snap.prescription ?? null,
    labResult: snap.labResult ?? null,
  };
}

function formatRecord(record) {
  if (!record) return null;
  return {
    ...record,
    _id: record.id,
  };
}

const CardRoomTransferExamination = {
  async create(data) {
    const status = data.status || 'SENT_TO_CARD_ROOM';
    if (!VALID_STATUSES.has(status)) {
      throw new Error(
        `Invalid status: ${status}. Expected one of: SENT_TO_CARD_ROOM, RECEIVED_BY_CARD_ROOM`
      );
    }

    const created = await prisma.cardRoomTransferExamination.create({
      data: {
        patientId: data.patientId,
        mrn: typeof data.mrn === 'string' ? data.mrn.trim() : data.mrn,
        patientName:
          typeof data.patientName === 'string' ? data.patientName.trim() : data.patientName,
        sourceRoom: data.sourceRoom || 'EXAMINATION_ROOM',
        destinationRoom: data.destinationRoom || 'CARD_ROOM',
        documents: normalizeDocuments(data.documents),
        snapshot: normalizeSnapshot(data.snapshot),
        remarks: typeof data.remarks === 'string' ? data.remarks : '',
        status,
        sentBy: data.sentBy || null,
        sentAt: data.sentAt ? new Date(data.sentAt) : new Date(),
        receivedAt: data.receivedAt ? new Date(data.receivedAt) : null,
      },
    });

    return formatRecord(created);
  },

  async find(filter = {}, options = {}) {
    const { orderBy = { sentAt: 'desc' }, limit, skip } = options;
    const rows = await prisma.cardRoomTransferExamination.findMany({
      where: filter,
      orderBy,
      ...(limit ? { take: limit } : {}),
      ...(skip ? { skip } : {}),
      include: {
        patient: {
          select: {
            id: true,
            patientId: true,
            cardNumber: true,
            fullName: true,
            patientCategory: true,
          },
        },
        sender: {
          select: { id: true, name: true, role: true, department: true },
        },
      },
    });

    return rows.map(formatRecord);
  },

  async findOne(filter = {}) {
    const row = await prisma.cardRoomTransferExamination.findFirst({
      where: filter,
      include: {
        patient: {
          select: {
            id: true,
            patientId: true,
            cardNumber: true,
            fullName: true,
            patientCategory: true,
          },
        },
        sender: {
          select: { id: true, name: true, role: true, department: true },
        },
      },
    });

    return formatRecord(row);
  },

  async findById(id) {
    const row = await prisma.cardRoomTransferExamination.findUnique({
      where: { id },
      include: {
        patient: {
          select: {
            id: true,
            patientId: true,
            cardNumber: true,
            fullName: true,
            patientCategory: true,
          },
        },
        sender: {
          select: { id: true, name: true, role: true, department: true },
        },
      },
    });

    return formatRecord(row);
  },

  async findByIdAndUpdate(id, updateData = {}) {
    const payload = updateData.$set ? updateData.$set : updateData;
    const data = { ...payload };

    if (data.status && !VALID_STATUSES.has(data.status)) {
      throw new Error(`Invalid status: ${data.status}`);
    }
    if (typeof data.mrn === 'string') {
      data.mrn = data.mrn.trim();
    }
    if (typeof data.patientName === 'string') {
      data.patientName = data.patientName.trim();
    }
    if (data.documents) {
      data.documents = normalizeDocuments(data.documents);
    }
    if (data.snapshot) {
      data.snapshot = normalizeSnapshot(data.snapshot);
    }
    if (data.sentAt) {
      data.sentAt = new Date(data.sentAt);
    }
    if (data.receivedAt) {
      data.receivedAt = new Date(data.receivedAt);
    }

    const updated = await prisma.cardRoomTransferExamination.update({
      where: { id },
      data,
    });

    return formatRecord(updated);
  },

  async findByIdAndDelete(id) {
    const deleted = await prisma.cardRoomTransferExamination.delete({
      where: { id },
    });
    return formatRecord(deleted);
  },

  async countDocuments(filter = {}) {
    return await prisma.cardRoomTransferExamination.count({ where: filter });
  },
};

export default CardRoomTransferExamination;