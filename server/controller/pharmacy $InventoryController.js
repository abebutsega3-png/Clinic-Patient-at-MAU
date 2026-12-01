import prisma from '../db/db.js';

const attachIdAliases = (record) => {
  if (!record || typeof record !== 'object') return record;
  const rawId = record.id ?? record._id;
  return rawId !== undefined ? { ...record, id: String(rawId), _id: String(rawId) } : record;
};

// 1. የክሊኒክ ኃላፊው የሚያያቸው የፋርማሲ መረጃዎች (Dashboard & Stock View)
export const getPharmacyOverview = async (req, res) => {
  try {
    const search = typeof req.query?.search === 'string' ? req.query.search.trim() : '';
    const statusFilter =
      typeof req.query?.statusFilter === 'string' ? req.query.statusFilter.trim() : '';

    const now = new Date();
    const threeMonthsLater = new Date();
    threeMonthsLater.setMonth(now.getMonth() + 3);

    // A. Stock Query Filter & Purchase Requests
    const [allMedicinesRows, purchaseRequestRows] = await Promise.all([
      prisma.medicine.findMany({
        ...(search
          ? {
              where: {
                name: { contains: search, mode: 'insensitive' },
              },
            }
          : {}),
        orderBy: { name: 'asc' },
      }),
      prisma.clinicApproval.findMany({
        where: { requestType: 'purchase' },
        select: {
          id: true,
          purchaseDetails: true,
          status: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);

    const allMedicines = allMedicinesRows.map(attachIdAliases);

    // B. Calculate Dynamic Metrics (Summary Cards)
    const totalItems = allMedicines.length;
    let lowStockCount = 0;
    let expiringSoonCount = 0;
    let outOfStockCount = 0;

    const medicinesWithStatus = allMedicines.map((med) => {
      let status = 'in_stock';
      const qty = Number(med.quantity ?? 0);
      const reorderLevel = Number(med.minReorderLevel ?? 0);

      if (qty === 0) {
        status = 'out_of_stock';
        outOfStockCount += 1;
      } else if (qty <= reorderLevel) {
        status = 'low_stock';
        lowStockCount += 1;
      }

      if (med.expiryDate && new Date(med.expiryDate) <= threeMonthsLater && qty > 0) {
        expiringSoonCount += 1;
      }

      return {
        ...med,
        computedStatus: status,
      };
    });

    // C. Status Filter
    const filteredMedicines =
      statusFilter && statusFilter !== 'all'
        ? medicinesWithStatus.filter((m) => m.computedStatus === statusFilter)
        : medicinesWithStatus;

    // D. Purchase Requests Status (Read-Only)
    const purchaseRequests = purchaseRequestRows.map(attachIdAliases);

    return res.status(200).json({
      success: true,
      summaryCards: {
        totalItems,
        lowStockCount,
        expiringSoonCount,
        outOfStockCount,
      },
      stockTable: filteredMedicines,
      purchaseRequests,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// 2. የመድኃኒት ስርጭት ሪፖርት (Dispensing Report with Date Filter)
export const getDispensingReport = async (req, res) => {
  try {
    const startDate = typeof req.query?.startDate === 'string' ? req.query.startDate.trim() : '';
    const endDate = typeof req.query?.endDate === 'string' ? req.query.endDate.trim() : '';

    const logs = await prisma.dispensingLog.findMany({
      ...(startDate && endDate
        ? {
            where: {
              dispensedAt: {
                gte: new Date(startDate),
                lte: new Date(endDate),
              },
            },
          }
        : {}),
      select: {
        medicineName: true,
        quantityDispensed: true,
      },
    });

    // Grouping & Aggregating Total Quantities Dispensed Per Medicine
    const groupedMap = new Map();
    for (const log of logs) {
      const key = log.medicineName || 'Unknown Medicine';
      const current = groupedMap.get(key) || {
        _id: key,
        medicineName: key,
        totalQuantityDispensed: 0,
        totalTimesDispensed: 0,
      };
      current.totalQuantityDispensed += Number(log.quantityDispensed ?? 0);
      current.totalTimesDispensed += 1;
      groupedMap.set(key, current);
    }

    const report = [...groupedMap.values()].sort(
      (a, b) => b.totalQuantityDispensed - a.totalQuantityDispensed
    );

    return res.status(200).json({ success: true, data: report });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};