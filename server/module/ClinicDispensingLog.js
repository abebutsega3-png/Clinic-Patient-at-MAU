import prisma from '../db/db.js';

function normalizeQuantity(val) {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) {
    throw new Error('quantityDispensed must be a non-negative number');
  }
  return num;
}

function formatRecord(record) {
  if (!record) return null;
  return {
    ...record,
    _id: record.id,
  };
}

const ClinicDispensingLog = {
  async create(data) {
    const medicineName = typeof data.medicineName === 'string' ? data.medicineName.trim() : '';
    if (!medicineName) {
      throw new Error('medicineName is required');
    }

    const created = await prisma.clinicDispensingLog.create({
      data: {
        medicineId: data.medicineId ? String(data.medicineId) : null,
        medicineName,
        quantityDispensed: normalizeQuantity(data.quantityDispensed),
        batchNumber: typeof data.batchNumber === 'string' ? data.batchNumber.trim() : '',
        expiryDate: data.expiryDate ? new Date(data.expiryDate) : null,
        department: typeof data.department === 'string' ? data.department.trim() : '',
        dispensedToPatientId:
          data.dispensedToPatientId !== undefined && data.dispensedToPatientId !== null
            ? String(data.dispensedToPatientId)
            : '',
        dispensedByDoctorOrPharmacist:
          typeof data.dispensedByDoctorOrPharmacist === 'string'
            ? data.dispensedByDoctorOrPharmacist.trim()
            : '',
        dispensedAt: data.dispensedAt ? new Date(data.dispensedAt) : new Date(),
      },
    });

    return formatRecord(created);
  },

  async find(filter = {}, options = {}) {
    const { orderBy = { dispensedAt: 'desc' }, limit, skip } = options;
    const rows = await prisma.clinicDispensingLog.findMany({
      where: filter,
      orderBy,
      ...(limit ? { take: limit } : {}),
      ...(skip ? { skip } : {}),
    });

    return rows.map(formatRecord);
  },

  async findOne(filter = {}) {
    const row = await prisma.clinicDispensingLog.findFirst({
      where: filter,
    });

    return formatRecord(row);
  },

  async findById(id) {
    const row = await prisma.clinicDispensingLog.findUnique({
      where: { id },
    });

    return formatRecord(row);
  },

  async findByIdAndUpdate(id, updateData = {}) {
    const payload = updateData.$set ? updateData.$set : updateData;
    const data = { ...payload };

    if (data.medicineName !== undefined) {
      const trimmed = typeof data.medicineName === 'string' ? data.medicineName.trim() : '';
      if (!trimmed) throw new Error('medicineName cannot be empty');
      data.medicineName = trimmed;
    }
    if (data.medicineId !== undefined) {
      data.medicineId = data.medicineId ? String(data.medicineId) : null;
    }
    if (data.quantityDispensed !== undefined) {
      data.quantityDispensed = normalizeQuantity(data.quantityDispensed);
    }
    if (typeof data.batchNumber === 'string') {
      data.batchNumber = data.batchNumber.trim();
    }
    if (data.expiryDate) {
      data.expiryDate = new Date(data.expiryDate);
    }
    if (typeof data.department === 'string') {
      data.department = data.department.trim();
    }
    if (data.dispensedToPatientId !== undefined && data.dispensedToPatientId !== null) {
      data.dispensedToPatientId = String(data.dispensedToPatientId);
    }
    if (typeof data.dispensedByDoctorOrPharmacist === 'string') {
      data.dispensedByDoctorOrPharmacist = data.dispensedByDoctorOrPharmacist.trim();
    }
    if (data.dispensedAt) {
      data.dispensedAt = new Date(data.dispensedAt);
    }

    const updated = await prisma.clinicDispensingLog.update({
      where: { id },
      data,
    });

    return formatRecord(updated);
  },

  async findByIdAndDelete(id) {
    const deleted = await prisma.clinicDispensingLog.delete({
      where: { id },
    });
    return formatRecord(deleted);
  },

  async countDocuments(filter = {}) {
    return await prisma.clinicDispensingLog.count({ where: filter });
  },
};

export default ClinicDispensingLog;