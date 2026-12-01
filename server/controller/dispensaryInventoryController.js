import prisma from '../db/db.js';
import { writeAuditEvent } from '../utils/auditLogger.js';

const isNonEmptyString = (value, maxLength) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= maxLength;

const isValidRecordId = (value) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 128;

const attachIdAliases = (record) => {
  if (!record || typeof record !== 'object') return record;
  const rawId = record.id ?? record._id;
  return rawId !== undefined ? { ...record, id: String(rawId), _id: String(rawId) } : record;
};

const parseExpiryDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
};

const transactionFailure = (res, error, action) => {
  console.error(`Failed to ${action}:`, error);
  return res.status(error.statusCode || 500).json({
    success: false,
    message: error.statusCode ? error.message : `Unable to ${action}.`,
  });
};

const itemUnitFrom = (transaction) => transaction?.items?.[0]?.uom || 'units';

export const getDispensaryStock = async (req, res) => {
  try {
    const [rawItems, settings] = await Promise.all([
      prisma.clinicInventory.findMany({
        orderBy: { itemName: 'asc' },
      }),
      prisma.clinicOperationalSettings.findUnique({
        where: { key: 'clinic' },
        select: { inventoryRules: true },
      }),
    ]);

    const items = rawItems.map(attachIdAliases);
    const defaultThreshold = settings?.inventoryRules?.defaultThreshold ?? 20;
    const expiryWarningDays = settings?.inventoryRules?.expiryWarningDays || 90;
    const categoryThresholds = new Map(
      (Array.isArray(settings?.inventoryRules?.categoryThresholds)
        ? settings.inventoryRules.categoryThresholds
        : []
      ).map(({ category, threshold }) => [String(category).trim().toLocaleLowerCase(), threshold])
    );

    const data = items.map((item) => {
      const batches = Array.isArray(item.batches) ? item.batches : [];
      const now = new Date();
      const expiryWarningDate = new Date(now.getTime() + expiryWarningDays * 24 * 60 * 60 * 1000);

      const stockBatches = batches.map((batch) => ({
        ...batch,
        expired: Boolean(batch?.expiryDate && new Date(batch.expiryDate) < now),
        expiringSoon: Boolean(
          batch?.expiryDate &&
            new Date(batch.expiryDate) >= now &&
            new Date(batch.expiryDate) <= expiryWarningDate
        ),
      }));

      const usableBatches = stockBatches.filter(
        (batch) =>
          Number(batch?.quantity) > 0 &&
          String(batch?.batchNumber || '').trim() &&
          batch?.expiryDate &&
          !batch.expired
      );

      const availableQuantity = Math.min(
        usableBatches.reduce((sum, batch) => sum + Number(batch.quantity), 0),
        Number(item.quantity) || 0
      );

      const categoryThreshold = categoryThresholds.get(
        String(item.category || '').trim().toLocaleLowerCase()
      );
      const reorderLevel = categoryThreshold ?? defaultThreshold ?? Number(item.reorderLevel);
      const expiryEntries = stockBatches.filter(
        (batch) => Number(batch?.quantity) > 0 && batch?.expiryDate
      );
      const expired = expiryEntries.some((batch) => batch.expired);
      const expiringSoon = expiryEntries.some((batch) => batch.expiringSoon);

      return {
        ...item,
        batches: stockBatches,
        availableQuantity,
        effectiveReorderLevel: reorderLevel,
        computedStatus:
          availableQuantity <= 0
            ? 'out_of_stock'
            : availableQuantity <= reorderLevel
              ? 'low_stock'
              : 'in_stock',
        expired,
        expiringSoon,
      };
    });

    return res.status(200).json({
      success: true,
      count: data.length,
      expiryWarningDays,
      data,
    });
  } catch (error) {
    console.error('Failed to load dispensary stock list:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load dispensary stock list.' });
  }
};

export const receiveDispensaryStock = async (req, res) => {
  const {
    itemCode = '',
    itemDescription,
    uom,
    subInventory = 'Clinical Pharmacy',
    itemCategory,
    batchNumber,
    serialNumber = '',
    quantity,
    unitPrice,
    expiryDate: expiryDateInput,
    modelNumber,
    transactionType = 'PO Receipt',
    source,
    poNumber = '',
    buyer = '',
    sequenceFrom = '',
    sequenceTo = '',
    remark = '',
  } = req.body || {};

  const expiryDate = parseExpiryDate(expiryDateInput);
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  if (
    !isNonEmptyString(itemDescription, 200) ||
    !isNonEmptyString(itemCode, 80) ||
    !isNonEmptyString(uom, 40) ||
    !isNonEmptyString(itemCategory, 120) ||
    !isNonEmptyString(batchNumber, 100) ||
    (serialNumber && !isNonEmptyString(serialNumber, 100)) ||
    !Number.isFinite(quantity) ||
    quantity <= 0 ||
    !Number.isFinite(unitPrice) ||
    unitPrice < 0 ||
    !expiryDate ||
    expiryDate < today ||
    !isNonEmptyString(modelNumber, 80) ||
    !isNonEmptyString(transactionType, 100) ||
    !isNonEmptyString(source, 160) ||
    (subInventory && !isNonEmptyString(subInventory, 120)) ||
    (poNumber && !isNonEmptyString(poNumber, 100)) ||
    (buyer && !isNonEmptyString(buyer, 160)) ||
    (sequenceFrom && !isNonEmptyString(sequenceFrom, 80)) ||
    (sequenceTo && !isNonEmptyString(sequenceTo, 80)) ||
    (remark && !isNonEmptyString(remark, 250))
  ) {
    return res.status(400).json({
      success: false,
      message:
        'Complete the required Model 19 item, batch, quantity, price, expiry, model, transaction type, and source fields with valid values.',
    });
  }

  try {
    const savedTransaction = await prisma.$transaction(async (tx) => {
      const cleanCode = itemCode.trim();
      const cleanName = itemDescription.trim();
      const cleanBatch = batchNumber.trim();
      const cleanSerial = serialNumber.trim();

      let item = cleanCode
        ? await tx.clinicInventory.findFirst({ where: { itemCode: cleanCode } })
        : null;

      if (!item) {
        const allItems = await tx.clinicInventory.findMany({
          select: { id: true, itemName: true, itemCode: true },
        });
        const matched = allItems.find(
          (cand) =>
            String(cand.itemName || '').trim().toLocaleLowerCase() ===
            cleanName.toLocaleLowerCase()
        );
        if (matched) {
          item = await tx.clinicInventory.findUnique({ where: { id: matched.id } });
        }
      }

      if (
        item &&
        (String(item.itemName || '').trim().toLocaleLowerCase() !==
          cleanName.toLocaleLowerCase() ||
          (item.itemCode &&
            String(item.itemCode).trim().toLocaleLowerCase() !==
              cleanCode.toLocaleLowerCase()))
      ) {
        const error = new Error(
          'The selected item code already belongs to a different inventory item.'
        );
        error.statusCode = 409;
        throw error;
      }

      const existingBatches = Array.isArray(item?.batches) ? [...item.batches] : [];
      const batchIndex = existingBatches.findIndex(
        (b) =>
          String(b?.batchNumber || '').trim().toLocaleLowerCase() ===
          cleanBatch.toLocaleLowerCase()
      );

      if (batchIndex >= 0) {
        const currentBatch = existingBatches[batchIndex];
        existingBatches[batchIndex] = {
          ...currentBatch,
          quantity: Number(currentBatch.quantity || 0) + quantity,
          unitPrice,
          expiryDate: expiryDate.toISOString(),
          ...(cleanSerial ? { serialNumber: cleanSerial } : {}),
        };
      } else {
        existingBatches.push({
          batchNumber: cleanBatch,
          serialNumber: cleanSerial,
          quantity,
          unitPrice,
          expiryDate: expiryDate.toISOString(),
        });
      }

      const nextQuantity = Number(item?.quantity || 0) + quantity;
      const nextExpiryDate =
        existingBatches
          .filter((b) => Number(b?.quantity) > 0 && b?.expiryDate)
          .sort((left, right) => new Date(left.expiryDate) - new Date(right.expiryDate))[0]
          ?.expiryDate || expiryDate.toISOString();

      const savedItem = item
        ? await tx.clinicInventory.update({
            where: { id: item.id },
            data: {
              itemName: cleanName,
              itemCode: cleanCode || item.itemCode,
              category: itemCategory.trim(),
              storageLocation: subInventory.trim(),
              unit: uom.trim(),
              quantity: nextQuantity,
              expiryDate: new Date(nextExpiryDate),
              batches: existingBatches,
            },
          })
        : await tx.clinicInventory.create({
            data: {
              itemName: cleanName,
              itemCode: cleanCode,
              category: itemCategory.trim(),
              storageLocation: subInventory.trim(),
              unit: uom.trim(),
              quantity: nextQuantity,
              reorderLevel: 0,
              expiryDate: new Date(nextExpiryDate),
              batches: existingBatches,
            },
          });

      const createdTx = await tx.dispensaryInventoryTransaction.create({
        data: {
          modelNumber: modelNumber.trim(),
          modelType: 'Model 19',
          transactionType: transactionType.trim(),
          source: source.trim(),
          poNumber: poNumber.trim(),
          buyer: buyer.trim(),
          performedBy: String(req.user?.name || '').trim(),
          items: [
            {
              inventoryItemId: String(savedItem.id),
              itemCode: savedItem.itemCode,
              itemDescription: savedItem.itemName,
              uom: savedItem.unit,
              subInventory: savedItem.storageLocation,
              itemCategory: savedItem.category,
              batchNumber: cleanBatch,
              serialNumber: cleanSerial,
              quantity,
              unitPrice,
              totalAmount: quantity * unitPrice,
              expiryDate: expiryDate.toISOString(),
              sequenceFrom: sequenceFrom.trim(),
              sequenceTo: sequenceTo.trim(),
              remark: remark.trim(),
            },
          ],
        },
      });

      return attachIdAliases(createdTx);
    });

    await writeAuditEvent({
      req,
      action: 'DISPENSARY_MODEL19_RECEIPT',
      entityType: 'dispensary_inventory_transaction',
      entityId: String(savedTransaction.id),
      details: `Received ${quantity} ${uom} of ${itemDescription} under Model 19 ${modelNumber}.`,
    });

    req.app.get('io')?.emit('clinic:inventory-updated');
    return res.status(201).json({
      success: true,
      message: 'Stock received and Model 19 transaction recorded.',
      data: savedTransaction,
    });
  } catch (error) {
    return transactionFailure(res, error, 'receive stock');
  }
};

export const issueDispensaryStock = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  const {
    quantity,
    batchNumber = '',
    serialNumber = '',
    modelNumber,
    transactionType = 'Move Order Issue',
    destination,
    sequenceFrom = '',
    sequenceTo = '',
    remark = '',
  } = req.body || {};

  if (
    !isValidRecordId(id) ||
    !Number.isFinite(quantity) ||
    quantity <= 0 ||
    (batchNumber && !isNonEmptyString(batchNumber, 100)) ||
    (serialNumber && !isNonEmptyString(serialNumber, 100)) ||
    !isNonEmptyString(modelNumber, 80) ||
    !isNonEmptyString(transactionType, 100) ||
    !isNonEmptyString(destination, 160) ||
    (sequenceFrom && !isNonEmptyString(sequenceFrom, 80)) ||
    (sequenceTo && !isNonEmptyString(sequenceTo, 80)) ||
    (remark && !isNonEmptyString(remark, 250))
  ) {
    return res.status(400).json({
      success: false,
      message:
        'Provide a valid item, quantity, Model 22 number, transaction type, and destination.',
    });
  }

  try {
    const savedTransaction = await prisma.$transaction(async (tx) => {
      const item = await tx.clinicInventory.findUnique({ where: { id } });
      if (!item) {
        const error = new Error('Inventory item not found.');
        error.statusCode = 404;
        throw error;
      }

      if (Number(item.quantity) < quantity) {
        const error = new Error(
          `Insufficient stock. Only ${item.quantity} ${item.unit} remain.`
        );
        error.statusCode = 409;
        throw error;
      }

      const now = new Date();
      const rawBatches = Array.isArray(item.batches) ? item.batches : [];
      const cleanBatchFilter = batchNumber.trim().toLocaleLowerCase();
      const cleanSerial = serialNumber.trim();

      const selectableBatches = rawBatches
        .filter(
          (batch) =>
            Number(batch?.quantity) > 0 &&
            batch?.expiryDate &&
            new Date(batch.expiryDate) >= now &&
            (!cleanBatchFilter ||
              String(batch?.batchNumber || '').trim().toLocaleLowerCase() === cleanBatchFilter)
        )
        .sort((left, right) => new Date(left.expiryDate) - new Date(right.expiryDate));

      const totalBatchStock = selectableBatches.reduce(
        (sum, batch) => sum + Number(batch.quantity),
        0
      );
      const hasTrackedBatches = rawBatches.some((batch) => Number(batch?.quantity) > 0);

      if (cleanBatchFilter && !selectableBatches.length) {
        const error = new Error('The selected batch is unavailable or expired.');
        error.statusCode = 409;
        throw error;
      }

      if (hasTrackedBatches && !cleanBatchFilter && totalBatchStock < quantity) {
        const error = new Error(
          `Insufficient unexpired batch stock. Only ${totalBatchStock} ${item.unit} can be issued.`
        );
        error.statusCode = 409;
        throw error;
      }

      let remaining = quantity;
      const issuedLines = [];
      const deductedMap = new Map();

      if (selectableBatches.length) {
        for (const batch of selectableBatches) {
          if (remaining <= 0) break;
          const issued = Math.min(Number(batch.quantity), remaining);
          remaining -= issued;
          const key = String(batch.id ?? batch._id ?? batch.batchNumber);
          deductedMap.set(key, (deductedMap.get(key) || 0) + issued);

          issuedLines.push({
            inventoryItemId: String(item.id),
            itemCode: item.itemCode,
            itemDescription: item.itemName,
            uom: item.unit,
            subInventory: item.storageLocation,
            itemCategory: item.category,
            batchNumber: batch.batchNumber,
            serialNumber: cleanSerial || batch.serialNumber || '',
            quantity: issued,
            unitPrice: Number(batch.unitPrice) || 0,
            totalAmount: issued * (Number(batch.unitPrice) || 0),
            expiryDate: batch.expiryDate,
            sequenceFrom: sequenceFrom.trim(),
            sequenceTo: sequenceTo.trim(),
            remark: remark.trim(),
          });
        }

        if (remaining > 0) {
          const error = new Error(
            'Insufficient stock in the selected or unexpired batches.'
          );
          error.statusCode = 409;
          throw error;
        }
      } else {
        issuedLines.push({
          inventoryItemId: String(item.id),
          itemCode: item.itemCode,
          itemDescription: item.itemName,
          uom: item.unit,
          subInventory: item.storageLocation,
          itemCategory: item.category,
          batchNumber: '',
          serialNumber: cleanSerial,
          quantity,
          unitPrice: 0,
          totalAmount: 0,
          expiryDate: item.expiryDate,
          sequenceFrom: sequenceFrom.trim(),
          sequenceTo: sequenceTo.trim(),
          remark: remark.trim(),
        });
      }

      const nextBatches = rawBatches.map((batch) => {
        const key = String(batch.id ?? batch._id ?? batch.batchNumber);
        const deducted = deductedMap.get(key) || 0;
        return deducted > 0
          ? { ...batch, quantity: Number(batch.quantity) - deducted }
          : batch;
      });

      const nextQuantity = Number(item.quantity) - quantity;
      const nextExpiryDate = rawBatches.length
        ? nextBatches
            .filter(
              (batch) =>
                Number(batch?.quantity) > 0 &&
                batch?.expiryDate &&
                new Date(batch.expiryDate) >= now
            )
            .sort((left, right) => new Date(left.expiryDate) - new Date(right.expiryDate))[0]
            ?.expiryDate || null
        : item.expiryDate;

      await tx.clinicInventory.update({
        where: { id: item.id },
        data: {
          quantity: nextQuantity,
          ...(rawBatches.length
            ? {
                batches: nextBatches,
                expiryDate: nextExpiryDate ? new Date(nextExpiryDate) : null,
              }
            : {}),
        },
      });

      const createdTx = await tx.dispensaryInventoryTransaction.create({
        data: {
          modelNumber: modelNumber.trim(),
          modelType: 'Model 22',
          transactionType: transactionType.trim(),
          destination: destination.trim(),
          performedBy: String(req.user?.name || '').trim(),
          items: issuedLines,
        },
      });

      return attachIdAliases(createdTx);
    });

    await writeAuditEvent({
      req,
      action: 'DISPENSARY_MODEL22_ISSUE',
      entityType: 'dispensary_inventory_transaction',
      entityId: String(savedTransaction.id),
      details: `Issued ${quantity} ${itemUnitFrom(savedTransaction)} under Model 22 ${modelNumber} to ${destination}.`,
    });

    req.app.get('io')?.emit('clinic:inventory-updated');
    return res.status(200).json({
      success: true,
      message: 'Stock issued and Model 22 transaction recorded.',
      data: savedTransaction,
    });
  } catch (error) {
    return transactionFailure(res, error, 'issue stock');
  }
};

export const getDispensaryInventoryTransactions = async (req, res) => {
  const modelType = typeof req.query?.modelType === 'string' ? req.query.modelType : '';
  if (modelType && !['Model 19', 'Model 22'].includes(modelType)) {
    return res
      .status(400)
      .json({ success: false, message: 'Choose a valid inventory transaction model.' });
  }

  try {
    const transactions = await prisma.dispensaryInventoryTransaction.findMany({
      ...(modelType ? { where: { modelType } } : {}),
      orderBy: { transactionDate: 'desc' },
      take: 200,
    });

    return res.status(200).json({
      success: true,
      data: transactions.map(attachIdAliases),
    });
  } catch (error) {
    console.error('Failed to load dispensary inventory transactions:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to load dispensary inventory transactions.',
    });
  }
};