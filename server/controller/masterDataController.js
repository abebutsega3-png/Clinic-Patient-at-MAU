import prisma from '../db/db.js';
import { writeAuditEvent } from '../utils/auditLogger.js';
import { masterDataCategories, masterDataRecordCategories } from '../module/masterDataCatalog.js';

const departmentRequiredCategories = new Set(['service', 'lab_test']);
const categoryFields = {
  job_title: ['description', 'departmentId'],
  service: ['description', 'departmentId', 'durationMinutes'],
  patient_category: ['description'],
  visit_type: ['description'],
  priority: ['description'],
  queue_prefix: ['description'],
  queue_status: ['description'],
  medicine: ['description', 'strength', 'dosageForm', 'unit'],
  lab_test: ['description', 'departmentId'],
  unit: ['description'],
  campus_location: ['description', 'location'],
  academic_department: ['description', 'location'],
  referral_reason: ['description'],
  cancellation_reason: ['description'],
  reference_status: ['description'],
};

const isValidRecordId = (value) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 128;

const attachIdAliases = (record) => {
  if (!record || typeof record !== 'object') return record;
  const rawId = record.id ?? record._id;
  return rawId !== undefined ? { ...record, id: String(rawId), _id: String(rawId) } : record;
};

const addAuditEntry = (req, { entityType, entityId, action, changes = [], name }) =>
  writeAuditEvent({
    req,
    action,
    entityType,
    entityId: String(entityId ?? ''),
    changes,
    details: `${action.replaceAll('_', ' ')}: ${name}.`,
  });

const validateAndNormalize = async (body, existingCategory = '') => {
  const category = existingCategory || body.category;
  if (!masterDataRecordCategories.has(category)) {
    return { error: 'Select a supported master data category.' };
  }
  if (typeof body.code !== 'string' || typeof body.name !== 'string') {
    return { error: 'Code and name are required.' };
  }

  const code = body.code.trim().toUpperCase();
  const name = body.name.trim();
  if (!/^[A-Z0-9][A-Z0-9_-]{1,39}$/.test(code)) {
    return {
      error: 'Use a unique code with 2–40 letters, numbers, hyphens, or underscores.',
    };
  }
  if (name.length < 2 || name.length > 120) {
    return { error: 'Name must contain 2–120 characters.' };
  }
  if (body.status !== undefined && !['Active', 'Inactive'].includes(body.status)) {
    return { error: 'Status must be Active or Inactive.' };
  }
  if (body.description !== undefined && typeof body.description !== 'string') {
    return { error: 'Description must be a text value.' };
  }

  const normalized = {
    category,
    code,
    name,
    nameKey: name.toLowerCase(),
    description: typeof body.description === 'string' ? body.description.trim() : '',
    status: body.status || 'Active',
  };

  if (normalized.description.length > 1000) {
    return { error: 'Description cannot exceed 1000 characters.' };
  }

  for (const field of categoryFields[category]) {
    if (field === 'description' || field === 'durationMinutes') continue;
    if (body[field] !== undefined && typeof body[field] !== 'string') {
      return { error: `${field} must be a text value.` };
    }
    if (typeof body[field] === 'string') {
      normalized[field] = body[field].trim();
    }
    if (normalized[field] && normalized[field].length > 120) {
      return { error: `${field} cannot exceed 120 characters.` };
    }
  }

  if (category === 'service') {
    const duration = Number(body.durationMinutes);
    if (!Number.isInteger(duration) || duration < 1 || duration > 1440) {
      return { error: 'Estimated duration must be between 1 and 1440 minutes.' };
    }
    normalized.durationMinutes = duration;
  }

  if (category === 'medicine') {
    if (!normalized.strength || !normalized.dosageForm || !normalized.unit) {
      return { error: 'Medicine strength, dosage form, and catalog unit are required.' };
    }
    const unit = await prisma.masterDataRecord.findFirst({
      where: {
        category: 'unit',
        status: 'Active',
        nameKey: normalized.unit.toLowerCase(),
      },
      select: { name: true },
    });
    if (!unit) {
      return { error: 'Choose an active unit of measurement from the catalog.' };
    }
    normalized.unit = unit.name;
  }

  if (
    departmentRequiredCategories.has(category) ||
    (category === 'job_title' && normalized.departmentId)
  ) {
    const deptId = typeof normalized.departmentId === 'string' ? normalized.departmentId.trim() : '';
    if (!isValidRecordId(deptId)) {
      return { error: 'Choose a valid department or unit.' };
    }
    const department = await prisma.department.findFirst({
      where: {
        id: deptId,
        status: 'Active',
      },
      select: { id: true, name: true },
    });
    if (!department) {
      return { error: 'Choose an active department or unit.' };
    }
    normalized.departmentId = String(department.id);
    normalized.departmentName = department.name;
  } else {
    normalized.departmentId = null;
    normalized.departmentName = '';
  }

  return { data: normalized };
};

const recordChanges = (before, after) =>
  Object.keys(after)
    .filter((field) =>
      [
        'code',
        'name',
        'description',
        'departmentName',
        'location',
        'durationMinutes',
        'strength',
        'dosageForm',
        'unit',
        'status',
      ].includes(field)
    )
    .filter((field) => String(before[field] ?? '') !== String(after[field] ?? ''))
    .map((field) => ({
      field,
      from: String(before[field] ?? ''),
      to: String(after[field] ?? ''),
    }));

export const getMasterData = async (req, res) => {
  try {
    const category = typeof req.query?.category === 'string' ? req.query.category : '';
    const status = typeof req.query?.status === 'string' ? req.query.status : '';
    const search = typeof req.query?.search === 'string' ? req.query.search.trim() : '';

    if (
      category &&
      category !== 'all' &&
      !masterDataCategories.some((item) => item.value === category)
    ) {
      return res
        .status(400)
        .json({ success: false, message: 'Select a supported category filter.' });
    }
    if (status && !['all', 'All Status', 'Active', 'Inactive'].includes(status)) {
      return res
        .status(400)
        .json({ success: false, message: 'Select a supported status filter.' });
    }

    const activeStatusFilter =
      status && status !== 'all' && status !== 'All Status' ? status : '';

    const recordWhere = {
      ...(category && category !== 'all' && category !== 'department' ? { category } : {}),
      ...(activeStatusFilter ? { status: activeStatusFilter } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { code: { contains: search, mode: 'insensitive' } },
              { description: { contains: search, mode: 'insensitive' } },
              { departmentName: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const departmentWhere = {
      ...(activeStatusFilter ? { status: activeStatusFilter } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { code: { contains: search, mode: 'insensitive' } },
              { description: { contains: search, mode: 'insensitive' } },
              { location: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const includeDepartments = !category || category === 'all' || category === 'department';
    const includeRecords = category !== 'department';

    const [
      records,
      departments,
      allDepartmentsCount,
      allMasterRecords,
      activeRecordsCount,
      activeDepartmentsCount,
    ] = await Promise.all([
      includeRecords
        ? prisma.masterDataRecord.findMany({
            where: recordWhere,
            orderBy: [{ category: 'asc' }, { name: 'asc' }],
            take: 2000,
          })
        : Promise.resolve([]),
      includeDepartments
        ? prisma.department.findMany({
            where: departmentWhere,
            orderBy: { name: 'asc' },
            take: 1000,
          })
        : Promise.resolve([]),
      prisma.department.count(),
      prisma.masterDataRecord.findMany({
        select: { category: true },
      }),
      prisma.masterDataRecord.count({ where: { status: 'Active' } }),
      prisma.department.count({ where: { status: 'Active' } }),
    ]);

    const counts = {};
    for (const row of allMasterRecords) {
      if (row.category) {
        counts[row.category] = (counts[row.category] || 0) + 1;
      }
    }

    const departmentRows = departments.map((department) => ({
      ...attachIdAliases(department),
      category: 'department',
      recordType: 'department',
      departmentName: '',
    }));

    const recordRows = records.map((record) => ({
      ...attachIdAliases(record),
      recordType: 'master_data',
    }));

    const data = [...departmentRows, ...recordRows];
    const totalMasterCount = Object.values(counts).reduce((total, count) => total + count, 0);

    const summary = {
      departments: allDepartmentsCount,
      jobTitles: counts.job_title || 0,
      services: counts.service || 0,
      patientCategories: counts.patient_category || 0,
      activeRecords: activeRecordsCount + activeDepartmentsCount,
      totalRecords: allDepartmentsCount + totalMasterCount,
    };

    return res.status(200).json({
      success: true,
      count: data.length,
      data,
      summary,
      categories: masterDataCategories,
    });
  } catch (error) {
    console.error('Failed to load master data:', error);
    return res.status(500).json({ success: false, message: 'Unable to load master data.' });
  }
};

export const getActiveMasterDataCatalog = async (req, res) => {
  const category = typeof req.params?.category === 'string' ? req.params.category : '';
  if (!masterDataCategories.some((item) => item.value === category)) {
    return res
      .status(400)
      .json({ success: false, message: 'Select a supported master data category.' });
  }

  try {
    const rawData =
      category === 'department'
        ? await prisma.department.findMany({
            where: { status: 'Active' },
            select: {
              id: true,
              name: true,
              code: true,
              description: true,
              departmentType: true,
              location: true,
              status: true,
              usesQueue: true,
            },
            orderBy: { name: 'asc' },
          })
        : await prisma.masterDataRecord.findMany({
            where: { category, status: 'Active' },
            select: {
              id: true,
              category: true,
              code: true,
              name: true,
              description: true,
              departmentId: true,
              departmentName: true,
              location: true,
              durationMinutes: true,
              strength: true,
              dosageForm: true,
              unit: true,
              status: true,
            },
            orderBy: { name: 'asc' },
          });

    const data = rawData.map(attachIdAliases);
    return res.status(200).json({ success: true, count: data.length, data });
  } catch (error) {
    console.error('Failed to load active master data catalog:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to load the requested reference catalog.',
    });
  }
};

export const createMasterDataRecord = async (req, res) => {
  try {
    const validation = await validateAndNormalize(req.body || {});
    if (validation.error) {
      return res.status(400).json({ success: false, message: validation.error });
    }

    const created = await prisma.masterDataRecord.create({
      data: validation.data,
    });
    const record = attachIdAliases(created);

    await addAuditEntry(req, {
      entityType: 'master_data',
      entityId: record.id,
      action: 'MASTER_DATA_CREATED',
      changes: Object.entries(validation.data)
        .filter(
          ([field, value]) =>
            [
              'code',
              'name',
              'description',
              'departmentName',
              'location',
              'durationMinutes',
              'strength',
              'dosageForm',
              'unit',
              'status',
            ].includes(field) &&
            value !== '' &&
            value !== null &&
            value !== undefined
        )
        .map(([field, value]) => ({ field, from: '', to: String(value) })),
      name: record.name,
    });

    return res.status(201).json({
      success: true,
      message: 'Master data record created.',
      data: { ...record, recordType: 'master_data' },
    });
  } catch (error) {
    if (error?.code === 'P2002') {
      return res.status(409).json({
        success: false,
        message: 'A record with this code or name already exists in this category.',
      });
    }
    console.error('Failed to create master data record:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to create master data record.' });
  }
};

export const updateMasterDataRecord = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  if (!isValidRecordId(id)) {
    return res
      .status(400)
      .json({ success: false, message: 'Master data record ID is invalid.' });
  }

  try {
    const existing = await prisma.masterDataRecord.findUnique({ where: { id } });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, message: 'Master data record not found.' });
    }

    const validation = await validateAndNormalize(
      { ...(req.body || {}), category: existing.category },
      existing.category
    );
    if (validation.error) {
      return res.status(400).json({ success: false, message: validation.error });
    }

    const changes = recordChanges(existing, validation.data);
    const updated = await prisma.masterDataRecord.update({
      where: { id },
      data: validation.data,
    });
    const record = attachIdAliases(updated);

    if (changes.length) {
      await addAuditEntry(req, {
        entityType: 'master_data',
        entityId: record.id,
        action: 'MASTER_DATA_UPDATED',
        changes,
        name: record.name,
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Master data record updated.',
      data: { ...record, recordType: 'master_data' },
    });
  } catch (error) {
    if (error?.code === 'P2002') {
      return res.status(409).json({
        success: false,
        message: 'A record with this code or name already exists in this category.',
      });
    }
    console.error('Failed to update master data record:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to update master data record.' });
  }
};

export const updateMasterDataStatus = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  if (!isValidRecordId(id)) {
    return res
      .status(400)
      .json({ success: false, message: 'Master data record ID is invalid.' });
  }

  const { status } = req.body || {};
  if (!['Active', 'Inactive'].includes(status)) {
    return res
      .status(400)
      .json({ success: false, message: 'Status must be Active or Inactive.' });
  }

  try {
    const existing = await prisma.masterDataRecord.findUnique({ where: { id } });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, message: 'Master data record not found.' });
    }

    if (existing.status === status) {
      return res.status(200).json({
        success: true,
        message: `Record is already ${status.toLowerCase()}.`,
        data: { ...attachIdAliases(existing), recordType: 'master_data' },
      });
    }

    const previousStatus = existing.status;
    const updated = await prisma.masterDataRecord.update({
      where: { id },
      data: { status },
    });
    const record = attachIdAliases(updated);

    await addAuditEntry(req, {
      entityType: 'master_data',
      entityId: record.id,
      action: 'MASTER_DATA_STATUS_CHANGED',
      changes: [{ field: 'status', from: previousStatus, to: status }],
      name: record.name,
    });

    return res.status(200).json({
      success: true,
      message: `Record ${status.toLowerCase()} successfully.`,
      data: { ...record, recordType: 'master_data' },
    });
  } catch (error) {
    console.error('Failed to update master data status:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to update master data status.' });
  }
};

export const getMasterDataAuditHistory = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  if (!isValidRecordId(id)) {
    return res
      .status(400)
      .json({ success: false, message: 'Master data record ID is invalid.' });
  }

  const entityType = req.query?.entityType === 'department' ? 'department' : 'master_data';
  try {
    const history = await prisma.auditLog.findMany({
      where: { entityType, entityId: id },
      select: {
        id: true,
        userName: true,
        action: true,
        changes: true,
        details: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    return res.status(200).json({ success: true, data: history.map(attachIdAliases) });
  } catch (error) {
    console.error('Failed to load master data audit history:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load audit history.' });
  }
};