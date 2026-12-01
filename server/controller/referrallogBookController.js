import prisma from '../db/db.js';

const referralConditions = new Set(['Emergency', 'Non emergency', 'Sick leave']);
const stringFields = [
  'patientCardNumber',
  'diseaseHmisClassification',
  'referredByHealthProfession',
  'referredOrAmbulanceDriver',
  'time',
  'remark',
];
const mutableFields = new Set([
  ...stringFields,
  'serialNo',
  'date',
  'patientCondition',
  'examinationVisitId',
]);

const formatReferral = (referral) => ({
  ...referral,
  id: String(referral.id),
  _id: String(referral.id),
});

const normalizeReferralUpdate = (input) => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { error: 'Referral updates must be provided as an object.' };
  }

  const data = {};
  for (const field of mutableFields) {
    if (!Object.prototype.hasOwnProperty.call(input, field)) continue;
    const value = input[field];
    if (stringFields.includes(field)) {
      if (typeof value !== 'string') return { error: `${field} must be a string.` };
      data[field] = value.trim();
    } else if (field === 'serialNo') {
      if (!Number.isSafeInteger(value) || value < 1) {
        return { error: 'serialNo must be a positive whole number.' };
      }
      data[field] = value;
    } else if (field === 'date') {
      const date = new Date(value);
      if (typeof value !== 'string' || Number.isNaN(date.getTime())) {
        return { error: 'date must be a valid date.' };
      }
      data[field] = date;
    } else if (field === 'patientCondition') {
      if (!referralConditions.has(value)) return { error: 'patientCondition is not supported.' };
      data[field] = value;
    } else if (field === 'examinationVisitId') {
      if (value !== null && (typeof value !== 'string' || !value.trim() || value.length > 128)) {
        return { error: 'examinationVisitId must be a valid ID or null.' };
      }
      data[field] = value ? value.trim() : null;
    }
  }

  for (const field of [
    'patientCardNumber',
    'diseaseHmisClassification',
    'referredByHealthProfession',
  ]) {
    if (data[field] !== undefined && !data[field]) return { error: `${field} is required.` };
  }
  return { data };
};

const isValidId = (id) => typeof id === 'string' && id.trim().length > 0 && id.trim().length <= 128;

// GET /api/referrals
export const getAllReferrals = async (req, res) => {
  try {
    const search = typeof req.query?.search === 'string' ? req.query.search.trim() : '';
    const condition = typeof req.query?.condition === 'string' ? req.query.condition : '';
    const where = {
      ...(condition && condition !== 'All' ? { patientCondition: condition } : {}),
      ...(search
        ? {
            OR: [
              { patientCardNumber: { contains: search, mode: 'insensitive' } },
              { diseaseHmisClassification: { contains: search, mode: 'insensitive' } },
              { referredByHealthProfession: { contains: search, mode: 'insensitive' } },
              { referredOrAmbulanceDriver: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const referrals = await prisma.referralLog.findMany({
      where,
      orderBy: [{ date: 'desc' }, { serialNo: 'desc' }],
    });
    return res.status(200).json(referrals.map(formatReferral));
  } catch (error) {
    console.error('Failed to fetch referrals:', error);
    return res.status(500).json({ message: 'Failed to fetch referrals', error: error.message });
  }
};

// POST /api/referrals
export const createReferral = async (req, res) => {
  try {
    const {
      date,
      patientCardNumber,
      diseaseHmisClassification,
      patientCondition,
      referredByHealthProfession,
      referredOrAmbulanceDriver,
      time,
      remark,
    } = req.body || {};
    const condition = patientCondition || 'Non emergency';
    const ambulanceDriver = referredOrAmbulanceDriver || '';
    const referralTime = time || '';
    const referralRemark = remark || '';

    if (
      typeof patientCardNumber !== 'string' ||
      !patientCardNumber.trim() ||
      typeof diseaseHmisClassification !== 'string' ||
      !diseaseHmisClassification.trim() ||
      typeof referredByHealthProfession !== 'string' ||
      !referredByHealthProfession.trim()
    ) {
      return res.status(400).json({
        message:
          'Patient card number, disease/HMIS classification, and health profession are required.',
      });
    }
    if (!referralConditions.has(condition)) {
      return res.status(400).json({ message: 'Patient condition is not supported.' });
    }
    if ([ambulanceDriver, referralTime, referralRemark].some((value) => typeof value !== 'string')) {
      return res.status(400).json({ message: 'Referral text fields must be strings.' });
    }
    const referralDate = date ? new Date(date) : new Date();
    if (Number.isNaN(referralDate.getTime())) {
      return res.status(400).json({ message: 'Referral date must be valid.' });
    }

    const lastRecord = await prisma.referralLog.findFirst({
      orderBy: { serialNo: 'desc' },
      select: { serialNo: true },
    });

    const referral = await prisma.referralLog.create({
      data: {
        serialNo: lastRecord ? Number(lastRecord.serialNo) + 1 : 1,
        date: referralDate,
        patientCardNumber: patientCardNumber.trim(),
        diseaseHmisClassification: diseaseHmisClassification.trim(),
        patientCondition: condition,
        referredByHealthProfession: referredByHealthProfession.trim(),
        referredOrAmbulanceDriver: ambulanceDriver.trim(),
        time: referralTime.trim(),
        remark: referralRemark.trim(),
      },
    });

    const responseReferral = formatReferral(referral);
    const io = req.app.get('io');
    if (io) io.emit('referral:new', responseReferral);

    return res.status(201).json(responseReferral);
  } catch (error) {
    console.error('Failed to create referral:', error);
    return res.status(400).json({ message: 'Failed to create referral', error: error.message });
  }
};

// PUT /api/referrals/:id
export const updateReferral = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  if (!isValidId(id)) {
    return res.status(400).json({ message: 'Referral ID is invalid.' });
  }
  const { data, error: validationError } = normalizeReferralUpdate(req.body);
  if (validationError) {
    return res.status(400).json({ message: 'Failed to update referral', error: validationError });
  }

  try {
    const updated = await prisma.referralLog.update({
      where: { id },
      data,
    });
    return res.status(200).json(formatReferral(updated));
  } catch (error) {
    console.error('Failed to update referral:', error);
    if (error?.code === 'P2025') {
      return res.status(404).json({ message: 'Referral record not found' });
    }
    return res.status(400).json({ message: 'Failed to update referral', error: error.message });
  }
};

// DELETE /api/referrals/:id
export const deleteReferral = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  if (!isValidId(id)) {
    return res.status(400).json({ message: 'Referral ID is invalid.' });
  }
  try {
    await prisma.referralLog.delete({ where: { id } });
    return res.status(200).json({ message: 'Referral record deleted' });
  } catch (error) {
    console.error('Failed to delete referral:', error);
    if (error?.code === 'P2025') {
      return res.status(404).json({ message: 'Referral record not found' });
    }
    return res.status(400).json({ message: 'Failed to delete referral', error: error.message });
  }
};