import prisma from '../db/db.js';
import { writeAuditEvent } from '../utils/auditLogger.js';

const clinicTimeZone = 'Africa/Addis_Ababa';

const isValidRecordId = (value) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 128;

const attachIdAliases = (record) => {
  if (!record || typeof record !== 'object') return record;
  const rawId = record.id ?? record._id;
  return rawId !== undefined ? { ...record, id: String(rawId), _id: String(rawId) } : record;
};

const hasDocumentedAllergies = (allergies = []) =>
  Array.isArray(allergies) &&
  allergies.some(
    (allergy) =>
      typeof allergy === 'string' &&
      allergy.trim() &&
      !/^(nka|no known allergies)$/i.test(allergy.trim())
  );

const getClinicDateKey = (date) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en', {
      timeZone: clinicTimeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(date)
      .map(({ type, value }) => [type, value])
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
};

const isActivePrescriptionVisit = (visit) => {
  const exam = visit?.examination && typeof visit.examination === 'object' ? visit.examination : null;
  const prescriptions = Array.isArray(exam?.prescriptions) ? exam.prescriptions : [];
  if (!prescriptions.length) return false;
  const rxStatus = exam?.prescriptionStatus;
  return rxStatus === undefined || rxStatus === null || ['Pending', 'Partially dispensed', ''].includes(rxStatus);
};

export const getDispensaryDashboard = async (req, res) => {
  try {
    const activeRole = String(req.user?.activeRole || req.user?.role || '')
      .trim()
      .toLowerCase()
      .replace(/[_-]+/g, ' ');
    const isPharmacist = activeRole === 'pharmacist';
    const today = getClinicDateKey(new Date());
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const now = new Date();

    const [
      inventoryRows,
      settings,
      dispensaryDepartment,
      candidateVisits,
      allPatients,
      allQueueRows,
      recentDispensingLogs,
      recentRequisitions,
    ] = await Promise.all([
      prisma.clinicInventory.findMany({
        orderBy: { itemName: 'asc' },
        select: {
          id: true,
          itemName: true,
          itemCode: true,
          category: true,
          storageLocation: true,
          quantity: true,
          reorderLevel: true,
          unit: true,
          expiryDate: true,
          batches: true,
        },
      }),
      prisma.clinicOperationalSettings.findUnique({
        where: { key: 'clinic' },
        select: { inventoryRules: true },
      }),
      prisma.department.findFirst({
        where: { code: 'DISP', status: 'Active' },
        select: { id: true, name: true },
      }),
      prisma.clinicVisit.findMany({
        orderBy: { visitDate: 'asc' },
        take: 300,
        select: {
          id: true,
          visitId: true,
          patientId: true,
          patientName: true,
          patientRecordId: true,
          visitDate: true,
          department: true,
          emergency: true,
          diagnosis: true,
          examination: true,
        },
      }),
      prisma.patient.findMany({
        select: {
          id: true,
          patientId: true,
          fullName: true,
          cardNumber: true,
          universityIdNumber: true,
          governmentIdNumber: true,
          age: true,
          sex: true,
          phoneNumber: true,
          region: true,
          town: true,
          woreda: true,
          kebele: true,
          allergies: true,
        },
      }),
      prisma.queue.findMany({
        select: {
          id: true,
          patientId: true,
          patientName: true,
          visitId: true,
          queueNumber: true,
          clinicDate: true,
          department: true,
          priority: true,
          status: true,
          arrivedAt: true,
        },
      }),
      prisma.clinicDispensingLog.findMany({
        where: { dispensedAt: { gte: sevenDaysAgo } },
        select: {
          medicineName: true,
          quantityDispensed: true,
          dispensedToPatientId: true,
          dispensedAt: true,
        },
      }),
      prisma.storeRequisition.findMany({
        where: { department: { contains: 'Dispensary', mode: 'insensitive' } },
        orderBy: { updatedAt: 'desc' },
        take: 20,
        select: { status: true, requisitionNo: true, model22Reference: true, updatedAt: true },
      }),
    ]);

    const inventory = inventoryRows.map(attachIdAliases);
    const patientsById = new Map(allPatients.map((p) => [String(p.id), p]));
    const patientsByCode = new Map(allPatients.filter((p) => p.patientId).map((p) => [p.patientId, p]));

    const prescriptionVisits = candidateVisits
      .filter(isActivePrescriptionVisit)
      .slice(0, 100);

    const expiryWarningDays = settings?.inventoryRules?.expiryWarningDays || 90;
    const expiryWarningDate = new Date(Date.now() + expiryWarningDays * 24 * 60 * 60 * 1000);
    const thresholds = new Map(
      (Array.isArray(settings?.inventoryRules?.categoryThresholds)
        ? settings.inventoryRules.categoryThresholds
        : []
      ).map(({ category, threshold }) => [String(category || '').trim().toLocaleLowerCase(), threshold])
    );
    const defaultThreshold = settings?.inventoryRules?.defaultThreshold ?? 20;

    const inventoryStatus = inventory.map((item) => {
      const batches = Array.isArray(item.batches) ? item.batches : [];
      const entries = (
        batches.length
          ? batches.filter((batch) => Number(batch?.quantity) > 0 && batch?.expiryDate)
          : Number(item.quantity) > 0 && item.expiryDate
            ? [{ quantity: item.quantity, expiryDate: item.expiryDate }]
            : []
      ).map((batch) => {
        const expiryDate = new Date(batch.expiryDate);
        return {
          expiryDate: batch.expiryDate,
          expired: expiryDate < now,
          expiringSoon: expiryDate >= now && expiryDate <= expiryWarningDate,
        };
      });

      const expired = entries.some((batch) => batch.expired);
      const expiringSoon = entries.some((batch) => batch.expiringSoon);
      const firstAlertExpiry = entries
        .filter((batch) => batch.expired || batch.expiringSoon)
        .sort((left, right) => new Date(left.expiryDate) - new Date(right.expiryDate))[0]?.expiryDate;

      const availableQuantity = batches.length
        ? Math.min(
            batches
              .filter(
                (batch) =>
                  Number(batch?.quantity) > 0 &&
                  String(batch?.batchNumber || '').trim() &&
                  batch?.expiryDate &&
                  new Date(batch.expiryDate) >= now
              )
              .reduce((sum, batch) => sum + Number(batch.quantity), 0),
            Number(item.quantity) || 0
          )
        : 0;

      const categoryThreshold = thresholds.get(
        String(item.category || '').trim().toLocaleLowerCase()
      );
      const reorderLevel = categoryThreshold ?? defaultThreshold ?? Number(item.reorderLevel);

      return {
        ...item,
        computedStatus:
          availableQuantity <= 0
            ? 'out_of_stock'
            : availableQuantity <= reorderLevel
              ? 'low_stock'
              : 'in_stock',
        availableQuantity,
        expired,
        expiringSoon,
        firstAlertExpiry,
      };
    });

    const activeQueueStatuses = new Set(['waiting', 'called', 'routed', 'in_progress']);
    const priorityRank = (p) => (p === 'Emergency' ? 3 : p === 'Urgent' ? 2 : 1);

    const filteredQueue =
      isPharmacist && dispensaryDepartment
        ? allQueueRows
            .filter(
              (q) =>
                q.clinicDate === today &&
                q.department === dispensaryDepartment.name &&
                activeQueueStatuses.has(q.status)
            )
            .sort(
              (a, b) =>
                priorityRank(b.priority) - priorityRank(a.priority) ||
                new Date(a.arrivedAt || 0) - new Date(b.arrivedAt || 0)
            )
        : [];

    const todayQueueCount = isPharmacist && dispensaryDepartment ? filteredQueue.length : null;
    const pendingDispenseCount = isPharmacist && dispensaryDepartment ? prescriptionVisits.length : null;
    const dispensedTodayCount = recentDispensingLogs
      .filter((log) => getClinicDateKey(new Date(log.dispensedAt)) === today)
      .reduce((sum, log) => sum + Number(log.quantityDispensed || 0), 0);
    const latestRequisition = recentRequisitions[0] || null;
    const pendingRequisitionCount = recentRequisitions.filter((request) =>
      ['Pending Approval', 'Partially Issued', 'Partially Received'].includes(request.status)
    ).length;
    const pendingModel20Count = recentRequisitions.filter((request) =>
      ['Pending Approval', 'Approved', 'Partially Issued'].includes(request.status)
    ).length;
    const pendingModel22Count = recentRequisitions.filter((request) =>
      ['Issued', 'Issued (Model 22)', 'Partially Issued', 'Partially Received'].includes(request.status)
    ).length;
    const queue = filteredQueue.slice(0, 8);

    const trendMap = new Map();
    const topDispensedMap = new Map();

    for (const log of recentDispensingLogs) {
      const logDate = new Date(log.dispensedAt);
      const dayKey = getClinicDateKey(logDate);
      const dayEntry = trendMap.get(dayKey) || {
        date: dayKey,
        quantityDispensed: 0,
        patientSet: new Set(),
      };
      dayEntry.quantityDispensed += Number(log.quantityDispensed || 0);
      if (typeof log.dispensedToPatientId === 'string' && log.dispensedToPatientId.trim() !== '') {
        dayEntry.patientSet.add(log.dispensedToPatientId.trim());
      }
      trendMap.set(dayKey, dayEntry);

      const medName = log.medicineName || 'Unknown Medicine';
      const medEntry = topDispensedMap.get(medName) || {
        name: medName,
        quantityDispensed: 0,
        timesDispensed: 0,
      };
      medEntry.quantityDispensed += Number(log.quantityDispensed || 0);
      medEntry.timesDispensed += 1;
      topDispensedMap.set(medName, medEntry);
    }

    const topDispensed = [...topDispensedMap.values()]
      .sort(
        (a, b) =>
          b.quantityDispensed - a.quantityDispensed || String(a.name).localeCompare(String(b.name))
      )
      .slice(0, 5);

    const lowStockItems = inventoryStatus
      .filter((item) => ['low_stock', 'out_of_stock'].includes(item.computedStatus))
      .slice(0, 5)
      .map(({ itemName, availableQuantity, unit, computedStatus }) => ({
        itemName,
        quantity: availableQuantity,
        unit,
        status: computedStatus,
      }));

    const expiryItems = inventoryStatus
      .filter((item) => item.expired || item.expiringSoon)
      .sort(
        (left, right) => new Date(left.firstAlertExpiry || 0) - new Date(right.firstAlertExpiry || 0)
      )
      .slice(0, 5)
      .map(({ itemName, firstAlertExpiry, expired }) => ({
        itemName,
        expiryDate: firstAlertExpiry,
        status: expired ? 'Expired' : 'Expiring soon',
      }));

    const firstTrendDate = new Date(`${today}T00:00:00.000Z`);
    firstTrendDate.setUTCDate(firstTrendDate.getUTCDate() - 6);
    const completeWeeklyTrend = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(firstTrendDate);
      date.setUTCDate(date.getUTCDate() + index);
      const dateKey = date.toISOString().slice(0, 10);
      const found = trendMap.get(dateKey);
      return found
        ? {
            date: dateKey,
            quantityDispensed: found.quantityDispensed,
            patientCount: found.patientSet.size,
          }
        : { date: dateKey, quantityDispensed: 0, patientCount: 0 };
    });

    return res.status(200).json({
      success: true,
      data: {
        summary: {
          todayQueueCount,
          pendingDispenseCount,
          dispensedTodayCount,
          pendingRequisitionCount,
          pendingModel20Count,
          pendingModel22Count,
          latestRequisitionStatus: latestRequisition?.status || null,
          latestRequisitionNo: latestRequisition?.requisitionNo || null,
          lowStockCount: inventoryStatus.filter((item) =>
            ['low_stock', 'out_of_stock'].includes(item.computedStatus)
          ).length,
          expiringSoonCount: inventoryStatus.filter((item) => item.expiringSoon).length,
          expiredCount: inventoryStatus.filter((item) => item.expired).length,
          totalStockItems: inventoryStatus.length,
        },
        queueAvailable: isPharmacist && Boolean(dispensaryDepartment),
        pendingQueue: queue.map((item) => {
          const matchedPatient = item.patientId ? patientsByCode.get(item.patientId) : null;
          return {
            patientName: item.patientName || 'Patient',
            cardNumber: matchedPatient?.cardNumber || item.patientId,
            queueNumber: item.queueNumber || '—',
            priority: item.priority,
            status: item.status,
            arrivedAt: item.arrivedAt,
            prescriptionAvailable: false,
          };
        }),
        pendingPrescriptions: prescriptionVisits.map((visit) => {
          const exam = visit.examination && typeof visit.examination === 'object' ? visit.examination : {};
          const patient =
            (visit.patientRecordId ? patientsById.get(String(visit.patientRecordId)) : null) ||
            (visit.patientId ? patientsByCode.get(visit.patientId) : null) ||
            null;
          const rxList = Array.isArray(exam.prescriptions) ? exam.prescriptions : [];

          return {
            visitId: String(visit.id),
            visitNumber: visit.visitId || '',
            patientName: patient?.fullName || visit.patientName || 'Patient',
            cardNumber: patient?.cardNumber || visit.patientId || '—',
            sex: patient?.sex || '',
            age: patient?.age ?? null,
            governmentIdNumber: patient?.governmentIdNumber || '',
            phoneNumber: patient?.phoneNumber || '',
            region: patient?.region || '',
            town: patient?.town || '',
            woreda: patient?.woreda || '',
            kebele: patient?.kebele || '',
            visitDate: visit.visitDate,
            diagnosis: visit.diagnosis || '',
            sourceRoom: visit.emergency
              ? 'Emergency Room'
              : (['Examination Room', 'Emergency Room'].includes(visit.department)
                  ? visit.department
                  : 'Examination Room'),
            studentId: patient?.universityIdNumber || '',
            allergies: patient?.allergies || [],
            status: exam.prescriptionStatus || 'Pending',
            patientType: exam.prescriptionPatientType || 'outpatient',
            weight: exam.vitals?.weight || '',
            prescriber: exam.prescriber || {},
            evaluatedBy: exam.prescriptionEvaluatedBy || '',
            evaluatedAt: exam.prescriptionEvaluatedAt || null,
            allergyReviewedBy: exam.prescriptionAllergyReviewedBy || '',
            allergyReviewedAt: exam.prescriptionAllergyReviewedAt || null,
            allergyVerification: exam.prescriptionAllergyVerification || '',
            allergyReviewed: Boolean(
              exam.prescriptionAllergyVerification ===
                (hasDocumentedAllergies(patient?.allergies || []) ? 'known-allergies' : 'nka') &&
                exam.prescriptionAllergyReviewedBy &&
                exam.prescriptionAllergyReviewedAt
            ),
            dispensedBy: exam.prescriptionDispensedBy || '',
            dispensedAt: exam.prescriptionDispensedAt || null,
            prescriptions: rxList.map((item, idx) => ({
              id: String(item.id ?? item._id ?? idx),
              medicine: item.medicine,
              strength: item.strength || '',
              form: item.form || '',
              dose: item.dose || item.dosage || '',
              frequency: item.frequency || '',
              duration: item.duration || '',
              instructions: item.instructions || '',
              quantity: item.quantity || '',
              quantityUnit: item.quantityUnit || '',
              priceCents: item.priceCents || 0,
              stock: (() => {
                const stockItem = inventoryStatus.find(
                  (candidate) =>
                    String(candidate.itemName || '').trim().toLowerCase() ===
                    String(item.medicine || '').trim().toLowerCase()
                );
                return stockItem
                  ? {
                      quantity: stockItem.availableQuantity,
                      unit: stockItem.unit,
                      status: stockItem.computedStatus,
                      batches: (stockItem.batches || [])
                        .filter((batch) => Number(batch.quantity) > 0)
                        .map(({ batchNumber, quantity, expiryDate }) => ({
                          batchNumber,
                          quantity,
                          expiryDate,
                        })),
                    }
                  : { quantity: 0, unit: '', status: 'not_listed', batches: [] };
              })(),
            })),
          };
        }),
        alerts: { lowStockItems, expiryItems },
        model22Alerts: recentRequisitions
          .filter((request) => ['Issued', 'Issued (Model 22)', 'Partially Issued', 'Partially Received'].includes(request.status))
          .slice(0, 5)
          .map((request) => ({
            requisitionNo: request.requisitionNo,
            model22Reference: request.model22Reference || '—',
            status: request.status,
            updatedAt: request.updatedAt,
          })),
        inventory: inventoryStatus,
        expiryWarningDays,
        weeklyTrend: completeWeeklyTrend,
        topDispensed,
      },
    });
  } catch (error) {
    console.error('Failed to load dispensary dashboard:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load dispensary dashboard data.' });
  }
};

const parseReportDate = (value, endOfDay = false) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return null;
  const calendarDate = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(calendarDate.getTime()) || calendarDate.toISOString().slice(0, 10) !== value) {
    return null;
  }
  return new Date(
    calendarDate.getTime() + (endOfDay ? 21 * 60 * 60 * 1000 - 1 : -3 * 60 * 60 * 1000)
  );
};

export const getDispensaryHistory = async (req, res) => {
  const startDate = typeof req.query?.startDate === 'string' ? req.query.startDate : '';
  const endDate = typeof req.query?.endDate === 'string' ? req.query.endDate : '';
  const start = startDate ? parseReportDate(startDate) : null;
  const end = endDate ? parseReportDate(endDate, true) : null;

  if ((startDate && !start) || (endDate && !end) || (start && end && start > end)) {
    return res
      .status(400)
      .json({ success: false, message: 'Provide a valid report date range.' });
  }

  try {
    const logs = await prisma.clinicDispensingLog.findMany({
      ...(start || end
        ? {
            where: {
              dispensedAt: {
                ...(start ? { gte: start } : {}),
                ...(end ? { lte: end } : {}),
              },
            },
          }
        : {}),
      orderBy: { dispensedAt: 'desc' },
      take: 500,
    });
    const patientIds = [...new Set(logs.map((log) => log.dispensedToPatientId).filter(Boolean))];
    const [patients, visits] = await Promise.all([
      prisma.patient.findMany({
        where: { patientId: { in: patientIds } },
        select: {
          patientId: true,
          fullName: true,
          cardNumber: true,
          sex: true,
          age: true,
          universityIdNumber: true,
          governmentIdNumber: true,
          phoneNumber: true,
          region: true,
          town: true,
          woreda: true,
          kebele: true,
        },
      }),
      prisma.clinicVisit.findMany({
        where: { patientId: { in: patientIds } },
        orderBy: { visitDate: 'desc' },
        take: 1000,
        select: { patientId: true, visitDate: true, diagnosis: true, examination: true },
      }),
    ]);
    const patientMap = new Map(patients.map((patient) => [patient.patientId, patient]));
    const visitMap = new Map();
    for (const visit of visits) {
      if (visit.patientId && !visitMap.has(visit.patientId)) visitMap.set(visit.patientId, visit);
    }
    const data = logs.map((log) => {
      const patient = patientMap.get(log.dispensedToPatientId);
      const visit = visitMap.get(log.dispensedToPatientId);
      const examination = visit?.examination && typeof visit.examination === 'object'
        ? visit.examination
        : {};
      const prescription = (Array.isArray(examination.prescriptions) ? examination.prescriptions : [])
        .find((item) => String(item.medicine || '').trim().toLowerCase() === String(log.medicineName || '').trim().toLowerCase());
      const prescriptions = Array.isArray(examination.prescriptions) ? examination.prescriptions : [];
      const totalPriceCents = prescriptions.length
        ? prescriptions.reduce((sum, item) => sum + (Number(item.priceCents) || 0), 0)
        : prescription?.priceCents != null
          ? Number(prescription.priceCents)
          : null;
      return attachIdAliases({
        ...log,
        patientName: patient?.fullName || '',
        mrn: patient?.cardNumber || log.dispensedToPatientId || '',
        sex: patient?.sex || '',
        age: patient?.age ?? null,
        weight: examination.vitals?.weight || '',
        studentId: patient?.universityIdNumber || '',
        governmentIdNumber: patient?.governmentIdNumber || '',
        phoneNumber: patient?.phoneNumber || '',
        region: patient?.region || '',
        town: patient?.town || '',
        woreda: patient?.woreda || '',
        kebele: patient?.kebele || '',
        patientType: examination.prescriptionPatientType || 'outpatient',
        diagnosis: visit?.diagnosis || examination.diagnosis || examination.mainDiagnosis || '',
        drugDetails: prescription || null,
        totalPriceCents: Number.isFinite(totalPriceCents) ? totalPriceCents : null,
        prescriberQualification: examination.prescriber?.qualification || '',
        prescriberRegistration: examination.prescriber?.registration || '',
        prescriberSignedAt: examination.prescriber?.signedAt || null,
        evaluatedBy: examination.prescriptionEvaluatedBy || '',
        evaluatedAt: examination.prescriptionEvaluatedAt || null,
        evaluatorQualification: examination.prescriptionEvaluatorQualification || '',
        evaluatorRegistration: examination.prescriptionEvaluatorRegistration || '',
        prescriber: examination.prescriptionPrescriberName
          || examination.prescriberName
          || examination.prescriber?.name
          || '',
      });
    });

    return res.status(200).json({ success: true, data });
  } catch (error) {
    console.error('Failed to load dispensary issue history:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load dispensary issue history.' });
  }
};

export const savePrescriptionAllergyVerification = async (req, res) => {
  const visitId = typeof req.params?.visitId === 'string' ? req.params.visitId.trim() : '';
  const verification =
    typeof req.body?.verification === 'string' ? req.body.verification.trim() : '';

  if (
    !isValidRecordId(visitId) ||
    !['nka', 'known-allergies'].includes(verification)
  ) {
    return res
      .status(400)
      .json({ success: false, message: 'Select a valid patient allergy verification.' });
  }

  try {
    const visit = await prisma.clinicVisit.findUnique({ where: { id: visitId } });
    if (!visit) {
      return res.status(404).json({ success: false, message: 'Prescription visit not found.' });
    }

    const exam =
      visit.examination && typeof visit.examination === 'object' ? visit.examination : {};
    const prescriptions = Array.isArray(exam.prescriptions) ? exam.prescriptions : [];
    const currentStatus = exam.prescriptionStatus || 'Pending';

    if (!prescriptions.length || !['Pending', 'Partially dispensed'].includes(currentStatus)) {
      return res.status(409).json({
        success: false,
        message: 'Allergy verification is available only for an active prescription.',
      });
    }

    let patient = null;
    if (visit.patientRecordId && isValidRecordId(String(visit.patientRecordId))) {
      patient = await prisma.patient.findUnique({
        where: { id: String(visit.patientRecordId).trim() },
        select: { id: true, allergies: true },
      });
    }
    if (!patient && visit.patientId) {
      patient = await prisma.patient.findFirst({
        where: { patientId: String(visit.patientId) },
        select: { id: true, allergies: true },
      });
    }
    if (!patient) {
      return res.status(409).json({
        success: false,
        message:
          'Patient allergy information is unavailable. Verify the patient record first.',
      });
    }

    const expectedVerification = hasDocumentedAllergies(patient.allergies)
      ? 'known-allergies'
      : 'nka';
    if (verification !== expectedVerification) {
      return res.status(409).json({
        success: false,
        message:
          expectedVerification === 'nka'
            ? 'No allergy entries are recorded; confirm No Known Allergies with the patient.'
            : 'Known allergies are recorded; review those allergies with the patient.',
      });
    }

    const now = new Date();
    const updatedExamination = {
      ...exam,
      prescriptionAllergyVerification: verification,
      prescriptionAllergyReviewedBy: String(req.user?.name || '').trim(),
      prescriptionAllergyReviewedAt: now.toISOString(),
    };

    const savedVisit = await prisma.clinicVisit.update({
      where: { id: visit.id },
      data: { examination: updatedExamination },
    });

    await writeAuditEvent({
      req,
      action: 'PRESCRIPTION_ALLERGY_VERIFIED',
      entityType: 'clinic_visit',
      entityId: String(savedVisit.id),
      details: `Pharmacy recorded ${
        verification === 'nka' ? 'No Known Allergies' : 'known allergies reviewed'
      } for prescription ${savedVisit.visitId || savedVisit.patientId}.`,
    });

    req.app.get('io')?.emit('clinic:prescription-updated', { visitId: String(savedVisit.id) });
    return res
      .status(200)
      .json({ success: true, message: 'Patient allergy verification saved.', data: attachIdAliases(savedVisit) });
  } catch (error) {
    console.error('Failed to save prescription allergy verification:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to save patient allergy verification.' });
  }
};

export const updatePrescriptionDispensing = async (req, res) => {
  const visitId = typeof req.params?.visitId === 'string' ? req.params.visitId.trim() : '';
  const status = typeof req.body?.status === 'string' ? req.body.status.trim() : '';
  const allowedStatuses = new Set(['Pending', 'Dispensed', 'Cancelled']);
  const prices = req.body?.prices;

  if (!isValidRecordId(visitId) || !allowedStatuses.has(status) || !Array.isArray(prices)) {
    return res.status(400).json({
      success: false,
      message: 'Provide a valid prescription status and medicine price list.',
    });
  }

  try {
    const savedVisit = await prisma.$transaction(async (tx) => {
      const visit = await tx.clinicVisit.findUnique({ where: { id: visitId } });
      if (!visit) {
        const error = new Error('Prescription visit not found.');
        error.statusCode = 404;
        throw error;
      }

      const examination =
        visit.examination && typeof visit.examination === 'object' ? visit.examination : {};
      const prescriptions = Array.isArray(examination.prescriptions) ? examination.prescriptions : [];
      const currentStatus = examination.prescriptionStatus || 'Pending';

      if (!prescriptions.length) {
        const error = new Error('This visit has no prescription items to process.');
        error.statusCode = 409;
        throw error;
      }

      if (
        !['Pending', 'Partially dispensed'].includes(currentStatus) ||
        (currentStatus === 'Partially dispensed' && status === 'Pending')
      ) {
        const error = new Error(
          'This prescription is no longer available for the requested status change.'
        );
        error.statusCode = 409;
        throw error;
      }

      if (status === 'Dispensed') {
        let patient = null;
        if (visit.patientRecordId && isValidRecordId(String(visit.patientRecordId))) {
          patient = await tx.patient.findUnique({
            where: { id: String(visit.patientRecordId).trim() },
            select: { id: true, allergies: true },
          });
        }
        if (!patient && visit.patientId) {
          patient = await tx.patient.findFirst({
            where: { patientId: String(visit.patientId) },
            select: { id: true, allergies: true },
          });
        }
        if (!patient) {
          const error = new Error(
            'Patient allergy information is unavailable. Verify the patient record before dispensing.'
          );
          error.statusCode = 409;
          throw error;
        }

        const expectedVerification = hasDocumentedAllergies(patient.allergies)
          ? 'known-allergies'
          : 'nka';
        if (
          examination.prescriptionAllergyVerification !== expectedVerification ||
          !examination.prescriptionAllergyReviewedBy ||
          !examination.prescriptionAllergyReviewedAt
        ) {
          const error = new Error('Save the current allergy verification before dispensing.');
          error.statusCode = 409;
          throw error;
        }
      }

      if (
        prices.length !== prescriptions.length ||
        prices.some((item, index) => {
          const rxItem = prescriptions[index];
          const rxItemId = String(rxItem?.id ?? rxItem?._id ?? index);
          return (
            !item ||
            String(item.id) !== rxItemId ||
            !Number.isInteger(item.priceCents) ||
            item.priceCents < 0 ||
            item.priceCents > 100000000
          );
        })
      ) {
        const error = new Error(
          'Enter a valid non-negative Birr/Cent price for every prescribed medicine.'
        );
        error.statusCode = 400;
        throw error;
      }

      const allInventory = await tx.clinicInventory.findMany();

      if (status === 'Dispensed') {
        for (const prescription of prescriptions) {
          const quantityText = String(prescription.quantity || '').trim();
          const quantityMatch = quantityText.match(/^(\d+(?:\.\d+)?)$/);
          const quantity = quantityMatch ? Number(quantityMatch[1]) : NaN;
          if (!Number.isFinite(quantity) || quantity <= 0) {
            const error = new Error(
              `Add a numeric quantity for ${prescription.medicine} before dispensing.`
            );
            error.statusCode = 409;
            throw error;
          }

          const medNeedle = String(prescription.medicine || '').trim().toLowerCase();
          const inventoryItem = allInventory.find(
            (cand) => String(cand.itemName || '').trim().toLowerCase() === medNeedle
          );

          if (!inventoryItem) {
            const error = new Error(
              `${prescription.medicine} is not listed in dispensary inventory.`
            );
            error.statusCode = 409;
            throw error;
          }

          const now = new Date();
          const rawBatches = Array.isArray(inventoryItem.batches) ? inventoryItem.batches : [];
          const validSortedBatches = rawBatches
            .filter(
              (batch) =>
                Number(batch?.quantity) > 0 &&
                String(batch?.batchNumber || '').trim() &&
                batch?.expiryDate &&
                new Date(batch.expiryDate) >= now
            )
            .sort((left, right) => new Date(left.expiryDate) - new Date(right.expiryDate));

          const hasBatches = rawBatches.length > 0;
          const available = validSortedBatches.reduce(
            (sum, batch) => sum + Number(batch.quantity),
            0
          );
          const usableAvailable = Math.min(available, Number(inventoryItem.quantity));

          if (usableAvailable < quantity) {
            const error = new Error(
              `${prescription.medicine} is out of stock or has insufficient unexpired stock (available: ${usableAvailable}).`
            );
            error.statusCode = 409;
            throw error;
          }

          let remaining = quantity;
          const batchIssues = [];
          const deductedByBatchKey = new Map();

          if (hasBatches) {
            for (const batch of validSortedBatches) {
              if (!remaining) break;
              const issued = Math.min(Number(batch.quantity), remaining);
              remaining -= issued;
              const batchKey = String(batch.id ?? batch._id ?? batch.batchNumber);
              deductedByBatchKey.set(batchKey, (deductedByBatchKey.get(batchKey) || 0) + issued);
              batchIssues.push({
                batchNumber: batch.batchNumber || '',
                expiryDate: batch.expiryDate,
                quantityDispensed: issued,
              });
            }
          }

          const nextBatches = rawBatches.map((batch) => {
            const batchKey = String(batch.id ?? batch._id ?? batch.batchNumber);
            const deducted = deductedByBatchKey.get(batchKey) || 0;
            return deducted > 0
              ? { ...batch, quantity: Number(batch.quantity) - deducted }
              : batch;
          });

          const nextItemQty = Number(inventoryItem.quantity) - quantity;
          await tx.clinicInventory.update({
            where: { id: inventoryItem.id },
            data: {
              quantity: nextItemQty,
              batches: nextBatches,
            },
          });

          if (batchIssues.length) {
            await tx.clinicDispensingLog.createMany({
              data: batchIssues.map((issue) => ({
                medicineId: String(inventoryItem.id),
                medicineName: inventoryItem.itemName,
                quantityDispensed: issue.quantityDispensed,
                batchNumber: issue.batchNumber,
                expiryDate: new Date(issue.expiryDate),
                department: 'Pharmacy',
                dispensedToPatientId: visit.patientId,
                dispensedByDoctorOrPharmacist: String(req.user?.name || '').trim(),
                dispensedAt: now,
              })),
            });
          }
        }
      }

      const updatedPrescriptions = prescriptions.map((rx, index) => ({
        ...rx,
        priceCents: prices[index].priceCents,
      }));

      const now = new Date();
      const updatedExamination = {
        ...examination,
        prescriptions: updatedPrescriptions,
        prescriptionEvaluatedBy: String(req.user?.name || '').trim(),
        prescriptionEvaluatedAt: now.toISOString(),
        prescriptionStatus: status,
        ...(status === 'Dispensed' || status === 'Partially dispensed'
          ? {
              prescriptionDispensedBy: String(req.user?.name || '').trim(),
              prescriptionDispensedAt: now.toISOString(),
            }
          : {}),
      };

      return tx.clinicVisit.update({
        where: { id: visit.id },
        data: { examination: updatedExamination },
      });
    });

    await writeAuditEvent({
      req,
      action: `PRESCRIPTION_${status.toUpperCase().replaceAll(' ', '_')}`,
      entityType: 'clinic_visit',
      entityId: String(savedVisit.id),
      details: `Pharmacy updated prescription ${savedVisit.visitId || savedVisit.patientId} to ${status}.`,
    });

    req.app.get('io')?.emit('clinic:prescription-updated', { visitId: String(savedVisit.id) });
    if (status === 'Dispensed') req.app.get('io')?.emit('clinic:inventory-updated');

    return res.status(200).json({
      success: true,
      message: `Prescription ${status.toLowerCase()}.`,
      data: attachIdAliases(savedVisit),
    });
  } catch (error) {
    console.error('Failed to update pharmacy prescription:', error);
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode ? error.message : 'Unable to update the prescription.',
    });
  }
};