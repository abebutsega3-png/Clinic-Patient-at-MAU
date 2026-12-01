import prisma from '../db/db.js';

const attachIdAliases = (record) => {
  if (!record || typeof record !== 'object') return record;
  const rawId = record.id ?? record._id;
  return rawId !== undefined ? { ...record, id: String(rawId), _id: String(rawId) } : record;
};

const parseDateRange = (startDate, endDate) => {
  if (!startDate && !endDate) return null;
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  if (!datePattern.test(startDate || '') || !datePattern.test(endDate || '') || startDate > endDate) {
    return null;
  }
  const isCalendarDate = (value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  };
  if (!isCalendarDate(startDate) || !isCalendarDate(endDate)) return null;
  const start = new Date(`${startDate}T00:00:00.000Z`);
  const end = new Date(`${endDate}T23:59:59.999Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  return { start, end };
};

export const getPharmacyOverview = async (req, res) => {
  try {
    const search = typeof req.query?.search === 'string' ? req.query.search : '';
    const statusFilter = typeof req.query?.statusFilter === 'string' ? req.query.statusFilter : 'all';
    const now = new Date();

    if (!['all', 'in_stock', 'low_stock', 'out_of_stock', 'expired', 'expiring_soon'].includes(statusFilter)) {
      return res.status(400).json({ success: false, message: 'Choose a valid inventory status filter.' });
    }

    const [inventoryItems, allPurchaseRequests, settings] = await Promise.all([
      prisma.clinicInventory.findMany({
        orderBy: { itemName: 'asc' },
      }),
      prisma.clinicApproval.findMany({
        where: { requestType: 'purchase_request' },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: {
          id: true,
          requestNumber: true,
          applicantName: true,
          applicantId: true,
          department: true,
          reason: true,
          priority: true,
          purchase: true,
          status: true,
          fulfillmentStatus: true,
          createdAt: true,
        },
      }),
      prisma.clinicOperationalSettings.findUnique({
        where: { key: 'clinic' },
        select: { inventoryRules: true },
      }),
    ]);

    const purchaseRequests = allPurchaseRequests.map(attachIdAliases);
    const pendingPurchaseRequestCount = purchaseRequests.filter(
      (reqItem) => reqItem.status === 'pending'
    ).length;

    const expiryWarningDays = settings?.inventoryRules?.expiryWarningDays || 90;
    const expiryWarningDate = new Date(now.getTime() + expiryWarningDays * 24 * 60 * 60 * 1000);
    const categoryThresholds = new Map(
      (Array.isArray(settings?.inventoryRules?.categoryThresholds)
        ? settings.inventoryRules.categoryThresholds
        : []
      ).map(({ category, threshold }) => [String(category || '').trim().toLocaleLowerCase(), threshold])
    );
    const defaultThreshold = settings?.inventoryRules?.defaultThreshold ?? 20;

    const stockTable = inventoryItems.map((rawItem) => {
      const item = attachIdAliases(rawItem);
      const batches = Array.isArray(item.batches) ? item.batches : [];
      const datedBatches = batches
        .filter((batch) => batch?.expiryDate && Number(batch?.quantity) > 0)
        .map((batch) => ({
          batchNumber: batch.batchNumber || '',
          quantity: batch.quantity,
          expiryDate: batch.expiryDate,
        }))
        .sort((left, right) => new Date(left.expiryDate) - new Date(right.expiryDate));

      const expiryEntries = (
        datedBatches.length
          ? datedBatches
          : Number(item.quantity) > 0 && item.expiryDate
            ? [{ batchNumber: '', quantity: item.quantity, expiryDate: item.expiryDate }]
            : []
      ).map((batch) => {
        const expiryDate = new Date(batch.expiryDate);
        return {
          ...batch,
          expired: expiryDate < now,
          expiringSoon: expiryDate >= now && expiryDate <= expiryWarningDate,
        };
      });

      const expiryDates = expiryEntries.map(({ expiryDate }) => expiryDate);
      const expired = expiryEntries.some(({ expired: isExpired }) => isExpired);
      const expiringSoon = expiryEntries.some(({ expiringSoon: isExpiringSoon }) => isExpiringSoon);
      const categoryThreshold = categoryThresholds.get(
        String(item.category || '').trim().toLocaleLowerCase()
      );
      const effectiveReorderLevel = categoryThreshold ?? defaultThreshold ?? Number(item.reorderLevel);
      const computedStatus =
        Number(item.quantity) <= 0
          ? 'out_of_stock'
          : Number(item.quantity) <= effectiveReorderLevel
            ? 'low_stock'
            : 'in_stock';

      return {
        ...item,
        batches: datedBatches,
        expiryEntries,
        expiryDates,
        expired,
        expiringSoon,
        effectiveReorderLevel,
        computedStatus,
      };
    });

    const summaryCards = {
      totalItems: inventoryItems.length,
      lowStockCount: stockTable.filter((item) => item.computedStatus === 'low_stock').length,
      expiringSoonCount: stockTable.filter((item) => item.expiringSoon).length,
      outOfStockCount: stockTable.filter((item) => item.computedStatus === 'out_of_stock').length,
      expiredCount: stockTable.filter((item) => item.expired).length,
      pendingPurchaseRequestCount,
    };

    const searchNeedle = search.trim().toLocaleLowerCase();
    const filteredStock = stockTable.filter((item) => {
      if (searchNeedle && !String(item.itemName || '').toLocaleLowerCase().includes(searchNeedle)) {
        return false;
      }
      if (statusFilter === 'expired') return item.expired;
      if (statusFilter === 'expiring_soon') return item.expiringSoon;
      return statusFilter === 'all' || item.computedStatus === statusFilter;
    });

    return res.status(200).json({
      success: true,
      summaryCards,
      expiryWarningDays,
      stockTable: filteredStock,
      purchaseRequests,
    });
  } catch (error) {
    console.error('Failed to load clinic-head pharmacy overview:', error);
    return res.status(500).json({ success: false, message: 'Unable to load pharmacy inventory overview.' });
  }
};

export const getDispensingReport = async (req, res) => {
  const startDate = typeof req.query?.startDate === 'string' ? req.query.startDate : '';
  const endDate = typeof req.query?.endDate === 'string' ? req.query.endDate : '';
  const range = parseDateRange(startDate, endDate);
  if ((startDate || endDate) && !range) {
    return res.status(400).json({ success: false, message: 'Provide a valid start and end date for the report.' });
  }

  try {
    const logs = await prisma.clinicDispensingLog.findMany({
      ...(range
        ? {
            where: {
              dispensedAt: {
                gte: range.start,
                lte: range.end,
              },
            },
          }
        : {}),
      select: {
        medicineName: true,
        quantityDispensed: true,
        dispensedToPatientId: true,
      },
    });

    const groupedMap = new Map();
    for (const log of logs) {
      const medName = log.medicineName || 'Unknown Medicine';
      const entry = groupedMap.get(medName) || {
        _id: medName,
        totalQuantityDispensed: 0,
        totalTimesDispensed: 0,
        patientIds: new Set(),
      };
      entry.totalQuantityDispensed += Number(log.quantityDispensed || 0);
      entry.totalTimesDispensed += 1;
      if (typeof log.dispensedToPatientId === 'string' && log.dispensedToPatientId.trim() !== '') {
        entry.patientIds.add(log.dispensedToPatientId.trim());
      }
      groupedMap.set(medName, entry);
    }

    const report = [...groupedMap.values()]
      .map(({ _id, totalQuantityDispensed, totalTimesDispensed, patientIds }) => ({
        _id,
        totalQuantityDispensed,
        totalTimesDispensed,
        patientCount: patientIds.size,
      }))
      .sort(
        (left, right) =>
          right.totalQuantityDispensed - left.totalQuantityDispensed ||
          String(left._id).localeCompare(String(right._id))
      );

    return res.status(200).json({ success: true, data: report });
  } catch (error) {
    console.error('Failed to load clinic-head dispensing report:', error);
    return res.status(500).json({ success: false, message: 'Unable to load dispensing report.' });
  }
};