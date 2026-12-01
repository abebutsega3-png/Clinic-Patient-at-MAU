import prisma from '../db/db.js';

const recordDefaults = {
  patientName: '',
  screening: 'No',
  ncodDiagnosis: 'No',
  hivTbStatus: 'Neg / Neg',
  visitType: 'New',
  testResults: 'Normal',
  roadTrafficAccident: 'No',
  referral: 'No',
  address: '',
  doctorName: '',
  doctorSignature: '',
  notes: '',
};
const stringFields = [
  'identification',
  'mrn',
  'patientName',
  'diagnosis',
  'screening',
  'serviceDate',
  'ncodDiagnosis',
  'hivTbStatus',
  'visitType',
  'testResults',
  'sex',
  'roadTrafficAccident',
  'referral',
  'address',
  'doctorName',
  'doctorSignature',
  'date',
  'notes',
];
const nullableStringFields = new Set([
  'patientName',
  'hivTbStatus',
  'testResults',
  'address',
  'doctorName',
  'doctorSignature',
  'notes',
]);
const enumValues = {
  screening: ['Yes', 'No'],
  ncodDiagnosis: ['Yes', 'No'],
  visitType: ['New', 'Repeat'],
  sex: ['M', 'F'],
  roadTrafficAccident: ['Yes', 'No'],
  referral: ['Yes', 'No'],
};

const isValidRecordId = (value) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 128;

const normalizeRecord = (input) => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('OPD record must be provided as an object.');
  }
  const record = { ...recordDefaults };
  for (const field of stringFields) {
    if (!Object.prototype.hasOwnProperty.call(input, field)) continue;
    const value = input[field];
    if (value === null && nullableStringFields.has(field)) {
      record[field] = null;
      continue;
    }
    if (typeof value !== 'string') throw new Error(`${field} must be a string.`);
    record[field] = value;
  }
  for (const field of ['identification', 'mrn', 'diagnosis', 'serviceDate', 'date']) {
    if (!record[field]?.trim()) throw new Error(`${field} is required.`);
  }
  const age =
    typeof input.age === 'number'
      ? input.age
      : typeof input.age === 'string' && input.age.trim()
        ? Number(input.age)
        : Number.NaN;
  if (!Number.isInteger(age)) throw new Error('age must be a whole number.');
  record.age = age;
  if (!enumValues.sex.includes(record.sex)) throw new Error('sex must be M or F.');
  for (const [field, values] of Object.entries(enumValues)) {
    if (!values.includes(record[field])) throw new Error(`${field} is not supported.`);
  }
  return record;
};

const formatRecord = (record) => {
  if (!record || typeof record !== 'object') return record;
  const rawId = record.id ?? record._id;
  return rawId !== undefined ? { ...record, id: String(rawId), _id: String(rawId) } : record;
};

export const getOpdRegister = async (req, res) => {
  try {
    const search = typeof req.query?.search === 'string' ? req.query.search.trim() : '';
    const date = typeof req.query?.date === 'string' ? req.query.date : '';
    const records = await prisma.opdRecord.findMany({
      where: {
        ...(date ? { serviceDate: date } : {}),
        ...(search
          ? {
              OR: [
                { mrn: { contains: search, mode: 'insensitive' } },
                { patientName: { contains: search, mode: 'insensitive' } },
                { identification: { contains: search, mode: 'insensitive' } },
                { diagnosis: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
    });

    const totalPatients = records.length;
    const newPatients = records.filter((record) => record.visitType === 'New').length;
    const repeatPatients = records.filter((record) => record.visitType === 'Repeat').length;
    const referralPatients = records.filter((record) => record.referral === 'Yes').length;

    return res.status(200).json({
      success: true,
      summary: { totalPatients, newPatients, repeatPatients, referralPatients },
      data: records.map(formatRecord),
    });
  } catch (error) {
    console.error('Failed to load OPD register:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
};

export const createOpdRecord = async (req, res) => {
  try {
    const record = await prisma.opdRecord.create({ data: normalizeRecord(req.body) });
    const data = formatRecord(record);
    if (req.io) req.io.emit('opd-register-updated', data);
    return res.status(201).json({ success: true, data });
  } catch (error) {
    console.error('Failed to create OPD record:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
};

export const getOpdRecordById = async (req, res) => {
  try {
    const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
    if (!isValidRecordId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid OPD record ID' });
    }
    const record = await prisma.opdRecord.findUnique({ where: { id } });
    if (!record) return res.status(404).json({ success: false, message: 'OPD record not found' });
    return res.status(200).json({ success: true, data: formatRecord(record) });
  } catch (error) {
    console.error('Failed to load OPD record:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
};