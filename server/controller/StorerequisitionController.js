import { prisma } from '../db/db.js';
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

const normalizeRequisition = (rawReq) => {
  const reqObj = attachIdAliases(rawReq);
  const rawItems = Array.isArray(reqObj.items) ? reqObj.items : [];
  const items = rawItems.map((rawItem, idx) => {
    const item = attachIdAliases(rawItem);
    const itemId = String(item.id || item.requisitionItemId || `line-${idx + 1}`);
    return {
      ...item,
      id: itemId,
      _id: itemId,
      requestedQty: Number(item.requestedQty ?? 0),
      approvedQty: Number(item.approvedQty ?? 0),
      issuedQty: Number(item.issuedQty ?? 0),
      receivedQty: Number(item.receivedQty ?? 0),
      receipts: Array.isArray(item.receipts) ? item.receipts : [],
    };
  });
  return {
    ...reqObj,
    items,
    model22Issues: Array.isArray(reqObj.model22Issues) ? reqObj.model22Issues : [],
  };
};

const parseExpiryDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
};

const nextRequisitionSequence = async (year, client = prisma) => {
  const key = `store-requisition-${year}`;
  const existing = await client.queueCounter.findUnique({ where: { key } });
  if (existing) {
    const updated = await client.queueCounter.update({
      where: { key },
      data: { seq: { increment: 1 } },
    });
    return Number(updated.seq);
  }
  const created = await client.queueCounter.create({
    data: { key, seq: 1 },
  });
  return Number(created.seq);
};

const calculateStatus = (requisition) => {
  const lines = requisition.items || [];
  const allApprovedReceived =
    lines.length > 0 &&
    lines.every((item) => Number(item.receivedQty) >= Number(item.approvedQty));
  const allRequestedApproved = lines.every(
    (item) =>
      Number(item.approvedQty) === 0 ||
      Number(item.approvedQty) >= Number(item.requestedQty)
  );
  if (allApprovedReceived && allRequestedApproved) {
    return 'Received';
  }
  if (lines.some((item) => Number(item.receivedQty) > 0)) return 'Partially Received';
  if (lines.some((item) => Number(item.issuedQty) > 0)) {
    return lines.every(
      (item) =>
        Number(item.issuedQty) >= Number(item.approvedQty) &&
        (Number(item.approvedQty) === 0 ||
          Number(item.approvedQty) >= Number(item.requestedQty))
    )
      ? 'Issued (Model 22)'
      : 'Partially Issued';
  }
  return 'Approved';
};

const transactionFailure = (res, error, action) => {
  console.error(`Failed to ${action}:`, error);
  if (error?.name === 'VersionError' || error?.code === 'P2034') {
    return res.status(409).json({
      success: false,
      message: 'This requisition changed in another session. Refresh and retry.',
    });
  }
  return res.status(error?.statusCode || 500).json({
    success: false,
    message: error?.statusCode ? error.message : `Unable to ${action}.`,
  });
};

const recordWorkflowAudit = async (event) => {
  try {
    await writeAuditEvent(event);
    return '';
  } catch (error) {
    console.error('Store requisition was saved but its audit event failed:', error);
    return ' The change was saved, but its audit event could not be recorded; notify an administrator.';
  }
};

export const createRequisition = async (req, res) => {
  const { reason, items, model20Number } = req.body || {};
  const requestedBy = String(req.user?.name || '').trim();
  if (
    !requestedBy ||
    !isNonEmptyString(reason, 120) ||
    !Array.isArray(items) ||
    items.length < 1 ||
    items.length > 100 ||
    items.some(
      (item) =>
        !item ||
        !isNonEmptyString(item.itemCode, 80) ||
        !isNonEmptyString(item.itemDescription, 200) ||
        !isNonEmptyString(item.uom, 40) ||
        (item.itemCategory && !isNonEmptyString(item.itemCategory, 120)) ||
        !Number.isFinite(item.requestedQty) ||
        item.requestedQty <= 0
    )
  ) {
    return res.status(400).json({
      success: false,
      message:
        'Provide a requisition reason and at least one valid item with code, description, UOM, and positive quantity.',
    });
  }

  try {
    const year = new Date().getFullYear();
    const suppliedModel20 = typeof model20Number === 'string' ? model20Number.trim() : '';
    if (suppliedModel20 && !/^[A-Za-z0-9_-]{3,100}$/.test(suppliedModel20)) {
      return res.status(400).json({
        success: false,
        message: 'Model 20 Number must contain only letters, numbers, hyphen, or underscore.',
      });
    }
    let sequence = await nextRequisitionSequence(year);
    let requisitionNo = suppliedModel20 || `M20-${year}-${String(sequence).padStart(3, '0')}`;
    while (
      await prisma.storeRequisition.findFirst({
        where: { requisitionNo },
        select: { id: true },
      })
    ) {
      if (suppliedModel20) {
        return res.status(409).json({
          success: false,
          message: 'That Model 20 Number is already in use.',
        });
      }
      sequence = await nextRequisitionSequence(year);
      requisitionNo = `M20-${year}-${String(sequence).padStart(3, '0')}`;
    }

    const formattedItems = items.map((item, idx) => {
      const lineId = `line-${Date.now()}-${idx + 1}`;
      return {
        id: lineId,
        _id: lineId,
        itemCode: item.itemCode.trim(),
        itemDescription: item.itemDescription.trim(),
        uom: item.uom.trim(),
        itemCategory: isNonEmptyString(item.itemCategory, 120)
          ? item.itemCategory.trim()
          : 'Medical Supplies',
        dateRequired: typeof item.dateRequired === 'string' ? item.dateRequired.trim() : '',
        remark: typeof item.remark === 'string' ? item.remark.trim().slice(0, 250) : '',
        requestedQty: Number(item.requestedQty),
        approvedQty: 0,
        issuedQty: 0,
        receivedQty: 0,
        receipts: [],
      };
    });

    const created = await prisma.storeRequisition.create({
      data: {
        requisitionNo,
        requestedBy,
        reason: reason.trim(),
        status: 'Pending Approval',
        items: formattedItems,
        model22Issues: [],
      },
    });

    const normalized = normalizeRequisition(created);
    const auditWarning = await recordWorkflowAudit({
      req,
      action: 'STORE_REQUISITION_CREATE',
      entityType: 'store_requisition',
      entityId: normalized.id,
      details: `Submitted ${normalized.requisitionNo} with ${items.length} requested item(s).`,
    });
    req.app.get('io')?.emit('store-requisition-updated', {
      requisitionId: normalized.id,
      status: normalized.status,
    });

    return res.status(201).json({
      success: true,
      message: `Store requisition submitted successfully.${auditWarning}`,
      data: normalized,
    });
  } catch (error) {
    console.error('Failed to create store requisition:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to submit store requisition.' });
  }
};

export const getRequisitions = async (req, res) => {
  try {
    const rows = await prisma.storeRequisition.findMany({
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    return res.status(200).json({
      success: true,
      data: rows.map(normalizeRequisition),
    });
  } catch (error) {
    console.error('Failed to load store requisitions:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Unable to load store requisitions.' });
  }
};

export const decideRequisition = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  const { decision, approvalRemark = '', items = [] } = req.body || {};

  if (
    !isValidRecordId(id) ||
    !['approve', 'reject'].includes(decision) ||
    (approvalRemark && !isNonEmptyString(approvalRemark, 500))
  ) {
    return res.status(400).json({
      success: false,
      message: 'Provide a valid requisition, decision, and optional remark.',
    });
  }

  try {
    const existingRaw = await prisma.storeRequisition.findUnique({ where: { id } });
    if (!existingRaw) {
      return res.status(404).json({ success: false, message: 'Requisition not found.' });
    }

    const requisition = normalizeRequisition(existingRaw);
    const canApprove = [
      'Pending Approval',
      'Partially Issued',
      'Partially Received',
    ].includes(requisition.status);

    if (
      !canApprove ||
      (decision === 'reject' && requisition.status !== 'Pending Approval')
    ) {
      return res.status(409).json({
        success: false,
        message:
          'This requisition is not available for the selected approval decision.',
      });
    }

    let nextStatus = requisition.status;
    let nextRemark = String(approvalRemark || '').trim();
    let updatedItems = requisition.items;

    if (decision === 'reject') {
      if (!isNonEmptyString(approvalRemark, 500)) {
        return res.status(400).json({
          success: false,
          message: 'Enter a reason when rejecting a requisition.',
        });
      }
      nextStatus = 'Rejected';
      nextRemark = approvalRemark.trim();
    } else {
      if (!Array.isArray(items) || items.length !== requisition.items.length) {
        return res.status(400).json({
          success: false,
          message: 'Provide an approved quantity for every requested item.',
        });
      }

      const approvedById = new Map(
        items.map((item) => [
          String(item?.requisitionItemId ?? item?.id ?? item?._id ?? ''),
          Number(item?.approvedQty),
        ])
      );

      if (
        requisition.items.some((item) => {
          const quantity = approvedById.get(String(item.id));
          return (
            !Number.isFinite(quantity) ||
            quantity < Number(item.issuedQty) ||
            quantity > Number(item.requestedQty)
          );
        }) ||
        !requisition.items.some(
          (item) => approvedById.get(String(item.id)) > Number(item.issuedQty)
        )
      ) {
        return res.status(400).json({
          success: false,
          message:
            'Approved quantities cannot be below already-issued amounts or exceed requested amounts; at least one amount must remain approved.',
        });
      }

      updatedItems = requisition.items.map((item) => ({
        ...item,
        approvedQty: approvedById.get(String(item.id)),
      }));

      const tempRequisition = { ...requisition, items: updatedItems };
      nextStatus = updatedItems.some((item) => Number(item.issuedQty) > 0)
        ? calculateStatus(tempRequisition)
        : 'Approved';
    }

    const approvedAt = new Date();
    const updatedRaw = await prisma.storeRequisition.update({
      where: { id: requisition.id },
      data: {
        status: nextStatus,
        approvalRemark: nextRemark,
        items: updatedItems,
        approvedBy: String(req.user?.name || '').trim(),
        approvedAt,
      },
    });

    const updated = normalizeRequisition(updatedRaw);
    const auditWarning = await recordWorkflowAudit({
      req,
      action:
        decision === 'approve'
          ? 'STORE_REQUISITION_APPROVE'
          : 'STORE_REQUISITION_REJECT',
      entityType: 'store_requisition',
      entityId: updated.id,
      details: `${decision === 'approve' ? 'Approved' : 'Rejected'} ${
        updated.requisitionNo
      }.`,
    });
    req.app.get('io')?.emit('store-requisition-updated', {
      requisitionId: updated.id,
      status: updated.status,
    });

    return res.status(200).json({
      success: true,
      message: `Requisition ${decision}d.${auditWarning}`,
      data: updated,
    });
  } catch (error) {
    console.error('Failed to decide store requisition:', error);
    if (error?.name === 'VersionError' || error?.code === 'P2034') {
      return res.status(409).json({
        success: false,
        message: 'This requisition changed in another session. Refresh and retry.',
      });
    }
    return res.status(500).json({
      success: false,
      message: 'Unable to update store requisition approval.',
    });
  }
};

export const issueRequisition = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  const { model22Reference, items } = req.body || {};

  if (
    !isValidRecordId(id) ||
    !isNonEmptyString(model22Reference, 100) ||
    !Array.isArray(items) ||
    !items.length
  ) {
    return res.status(400).json({
      success: false,
      message: 'Provide the Model 22 number and issued quantities.',
    });
  }

  try {
    const existingRaw = await prisma.storeRequisition.findUnique({ where: { id } });
    if (!existingRaw) {
      return res.status(404).json({ success: false, message: 'Requisition not found.' });
    }

    const requisition = normalizeRequisition(existingRaw);
    if (
      ![
        'Approved',
        'Partially Issued',
        'Partially Received',
        'Issued',
        'Issued (Model 22)',
      ].includes(requisition.status)
    ) {
      return res.status(409).json({
        success: false,
        message: 'This requisition is not approved for issue.',
      });
    }

    const issueById = new Map();
    for (const item of items) {
      const key = String(item?.requisitionItemId ?? item?.id ?? item?._id ?? '').trim();
      const qty = Number(item?.quantity);
      if (!key || issueById.has(key) || !Number.isFinite(qty) || qty <= 0) {
        return res.status(400).json({
          success: false,
          message:
            'Each issue line must have a unique requisition item and positive quantity.',
        });
      }
      issueById.set(key, qty);
    }

    const issueLines = [];
    for (const item of requisition.items) {
      const quantity = issueById.get(String(item.id)) || 0;
      const remainingApproved = Number(item.approvedQty) - Number(item.issuedQty);
      if (quantity > remainingApproved) {
        return res.status(409).json({
          success: false,
          message: `Issue quantity exceeds the approved remaining quantity for ${item.itemDescription}.`,
        });
      }
      if (quantity > 0) {
        issueLines.push({ requisitionItemId: String(item.id), quantity });
      }
    }

    if (!issueLines.length || issueById.size !== issueLines.length) {
      return res.status(400).json({
        success: false,
        message: 'Include at least one valid quantity for a requested item.',
      });
    }

    const issuedMap = new Map(
      issueLines.map((line) => [String(line.requisitionItemId), Number(line.quantity)])
    );

    const updatedItems = requisition.items.map((item) => ({
      ...item,
      issuedQty: Number(item.issuedQty) + (issuedMap.get(String(item.id)) || 0),
    }));

    const issueDate = new Date();
    const cleanModel22 = model22Reference.trim();
    const nextModel22Issues = [
      ...requisition.model22Issues,
      {
        model22Reference: cleanModel22,
        issuedAt: issueDate.toISOString(),
        issuedBy: String(req.user?.name || '').trim(),
        items: issueLines,
      },
    ];

    const tempRequisition = { ...requisition, items: updatedItems };
    const nextStatus = calculateStatus(tempRequisition);

    const updatedRaw = await prisma.storeRequisition.update({
      where: { id: requisition.id },
      data: {
        items: updatedItems,
        model22Reference: cleanModel22,
        model22Issues: nextModel22Issues,
        issuedAt: issueDate,
        status: nextStatus,
      },
    });

    const updated = normalizeRequisition(updatedRaw);
    const auditWarning = await recordWorkflowAudit({
      req,
      action: 'STORE_REQUISITION_MODEL22_ISSUE',
      entityType: 'store_requisition',
      entityId: updated.id,
      details: `Recorded Model 22 ${cleanModel22} for ${updated.requisitionNo}.`,
    });
    req.app.get('io')?.emit('store-requisition-updated', {
      requisitionId: updated.id,
      status: updated.status,
    });

    return res.status(200).json({
      success: true,
      message: `Model 22 issue recorded.${auditWarning}`,
      data: updated,
    });
  } catch (error) {
    console.error('Failed to issue store requisition:', error);
    if (error?.name === 'VersionError' || error?.code === 'P2034') {
      return res.status(409).json({
        success: false,
        message: 'This requisition changed in another session. Refresh and retry.',
      });
    }
    return res
      .status(500)
      .json({ success: false, message: 'Unable to record Model 22 issue.' });
  }
};

export const receiveRequisition = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  const { items, model22Reference = '' } = req.body || {};

  if (
    !isValidRecordId(id) ||
    !Array.isArray(items) ||
    !items.length ||
    (model22Reference && !isNonEmptyString(model22Reference, 100)) ||
    items.some(
      (item) =>
        !item ||
        !isValidRecordId(String(item.requisitionItemId ?? item.id ?? item._id ?? '')) ||
        !Number.isFinite(Number(item.quantity)) ||
        Number(item.quantity) <= 0 ||
        !isNonEmptyString(item.batchNumber, 100) ||
        (item.serialNumber && !isNonEmptyString(item.serialNumber, 100)) ||
        !parseExpiryDate(item.expiryDate) ||
        !Number.isFinite(Number(item.unitPrice)) ||
        Number(item.unitPrice) < 0
    )
  ) {
    return res.status(400).json({
      success: false,
      message:
        'Provide received quantities, batch numbers, valid expiry dates, and non-negative unit prices for each line.',
    });
  }

  let savedRequisition;
  let savedTransaction;

  try {
    await prisma.$transaction(async (tx) => {
      const existingRaw = await tx.storeRequisition.findUnique({ where: { id } });
      if (!existingRaw) {
        const notFound = new Error('Requisition not found.');
        notFound.statusCode = 404;
        throw notFound;
      }

      const requisition = normalizeRequisition(existingRaw);
      if (
        ![
          'Partially Issued',
          'Issued',
          'Issued (Model 22)',
          'Partially Received',
        ].includes(requisition.status)
      ) {
        const conflict = new Error(
          'Only items recorded as issued on a Model 22 can be received.'
        );
        conflict.statusCode = 409;
        throw conflict;
      }

      const itemsById = new Map(
        requisition.items.map((line) => [String(line.id), { ...line }])
      );
      const allInventory = await tx.clinicInventory.findMany();
      const inventoryList = allInventory.map(attachIdAliases);

      const seenLines = new Set();
      const receiptLines = [];
      const receivedByActor = String(req.user?.name || '').trim();
      const receivedTimestamp = new Date().toISOString();

      for (const receivedLine of items) {
        const lineId = String(
          receivedLine.requisitionItemId ?? receivedLine.id ?? receivedLine._id ?? ''
        ).trim();
        const qty = Number(receivedLine.quantity);
        const unitPrice = Number(receivedLine.unitPrice);

        if (seenLines.has(lineId)) {
          const invalid = new Error(
            'A requisition line can only appear once per receipt.'
          );
          invalid.statusCode = 400;
          throw invalid;
        }
        seenLines.add(lineId);

        const requestLine = itemsById.get(lineId);
        if (
          !requestLine ||
          qty > Number(requestLine.issuedQty) - Number(requestLine.receivedQty)
        ) {
          const conflict = new Error(
            `Received quantity exceeds the outstanding issued quantity for ${
              requestLine?.itemDescription || 'an item'
            }.`
          );
          conflict.statusCode = 409;
          throw conflict;
        }

        const expiryDate = parseExpiryDate(receivedLine.expiryDate);
        const today = new Date();
        today.setUTCHours(0, 0, 0, 0);
        if (!expiryDate || expiryDate < today) {
          const invalid = new Error(
            `Enter an unexpired batch expiry date for ${requestLine.itemDescription}.`
          );
          invalid.statusCode = 400;
          throw invalid;
        }

        let inventoryItem = inventoryList.find(
          (inv) =>
            String(inv.itemCode || '').trim().toLowerCase() ===
            String(requestLine.itemCode || '').trim().toLowerCase()
        );

        if (
          inventoryItem &&
          (String(inventoryItem.itemName || '').trim().toLocaleLowerCase() !==
            String(requestLine.itemDescription || '').trim().toLocaleLowerCase() ||
            String(inventoryItem.unit || '').trim().toLocaleLowerCase() !==
              String(requestLine.uom || '').trim().toLocaleLowerCase())
        ) {
          const conflict = new Error(
            `Inventory code ${requestLine.itemCode} belongs to a different item or unit.`
          );
          conflict.statusCode = 409;
          throw conflict;
        }

        const batchNumber = receivedLine.batchNumber.trim();
        const serialNumber = String(receivedLine.serialNumber || '').trim();
        const existingBatches = Array.isArray(inventoryItem?.batches)
          ? inventoryItem.batches.map((b) => ({ ...b }))
          : [];

        const existingBatchIndex = existingBatches.findIndex(
          (batch) =>
            String(batch.batchNumber || '').trim().toLocaleLowerCase() ===
            batchNumber.toLocaleLowerCase()
        );

        if (existingBatchIndex >= 0) {
          const existingBatch = existingBatches[existingBatchIndex];
          if (
            !existingBatch.expiryDate ||
            new Date(existingBatch.expiryDate).toISOString().slice(0, 10) !==
              receivedLine.expiryDate ||
            Number(existingBatch.unitPrice) !== unitPrice
          ) {
            const conflict = new Error(
              `Batch ${batchNumber} already exists with different expiry or price details.`
            );
            conflict.statusCode = 409;
            throw conflict;
          }
          existingBatches[existingBatchIndex] = {
            ...existingBatch,
            quantity: Number(existingBatch.quantity || 0) + qty,
            ...(serialNumber ? { serialNumber } : {}),
          };
        } else {
          existingBatches.push({
            batchNumber,
            serialNumber,
            quantity: qty,
            unitPrice,
            expiryDate: expiryDate.toISOString(),
          });
        }

        const nextTotalQty = Number(inventoryItem?.quantity || 0) + qty;
        const earliestBatchExpiry =
          existingBatches
            .filter((batch) => Number(batch.quantity) > 0 && batch.expiryDate)
            .sort(
              (left, right) => new Date(left.expiryDate) - new Date(right.expiryDate)
            )[0]?.expiryDate || expiryDate.toISOString();

        const invData = {
          itemName: requestLine.itemDescription,
          itemCode: requestLine.itemCode,
          category:
            requestLine.itemCategory ||
            inventoryItem?.category ||
            'Medical Supplies',
          storageLocation: 'Clinical Pharmacy',
          quantity: nextTotalQty,
          reorderLevel: Number(inventoryItem?.reorderLevel ?? 0),
          unit: requestLine.uom,
          expiryDate: new Date(earliestBatchExpiry),
          batches: existingBatches,
        };

        let savedInv;
        if (inventoryItem?.id) {
          savedInv = attachIdAliases(
            await tx.clinicInventory.update({
              where: { id: inventoryItem.id },
              data: invData,
            })
          );
          const listIdx = inventoryList.findIndex((i) => i.id === inventoryItem.id);
          if (listIdx >= 0) inventoryList[listIdx] = savedInv;
        } else {
          savedInv = attachIdAliases(
            await tx.clinicInventory.create({
              data: invData,
            })
          );
          inventoryList.push(savedInv);
        }

        const prevReceipts = Array.isArray(requestLine.receipts)
          ? [...requestLine.receipts]
          : [];
        prevReceipts.push({
          quantity: qty,
          batchNumber,
          serialNumber,
          expiryDate: expiryDate.toISOString(),
          unitPrice,
          receivedAt: receivedTimestamp,
          receivedBy: receivedByActor,
        });

        itemsById.set(lineId, {
          ...requestLine,
          receivedQty: Number(requestLine.receivedQty) + qty,
          receipts: prevReceipts,
        });

        receiptLines.push({
          inventoryItemId: String(savedInv.id),
          itemCode: savedInv.itemCode,
          itemDescription: savedInv.itemName,
          uom: savedInv.unit,
          subInventory: savedInv.storageLocation,
          itemCategory: savedInv.category,
          batchNumber,
          serialNumber,
          quantity: qty,
          unitPrice,
          totalAmount: qty * unitPrice,
          expiryDate: expiryDate.toISOString(),
          remark: `Received against ${requisition.requisitionNo}`,
        });
      }

      const updatedItems = requisition.items.map(
        (line) => itemsById.get(String(line.id)) || line
      );
      const tempRequisition = { ...requisition, items: updatedItems };
      const nextStatus = calculateStatus(tempRequisition);
      const receivedAt = new Date();

      const updatedReqRaw = await tx.storeRequisition.update({
        where: { id: requisition.id },
        data: {
          items: updatedItems,
          status: nextStatus,
          receivedBy: receivedByActor,
          receivedAt,
        },
      });

      const createdTx = await tx.dispensaryInventoryTransaction.create({
        data: {
          modelNumber:
            String(model22Reference || '').trim() ||
            requisition.model22Reference ||
            requisition.requisitionNo,
          modelType: 'Model 22',
          transactionType: 'Store Requisition Receipt',
          source: 'MAU Main Medical Store',
          destination: 'Clinical Pharmacy',
          performedBy: receivedByActor,
          items: receiptLines,
        },
      });

      savedRequisition = normalizeRequisition(updatedReqRaw);
      savedTransaction = attachIdAliases(createdTx);
    });

    const auditWarning = await recordWorkflowAudit({
      req,
      action: 'STORE_REQUISITION_RECEIVE',
      entityType: 'store_requisition',
      entityId: savedRequisition.id,
      details: `Confirmed receipt for ${savedRequisition.requisitionNo}; dispensary inventory updated.`,
    });
    req.app.get('io')?.emit('store-requisition-updated', {
      requisitionId: savedRequisition.id,
      status: savedRequisition.status,
    });
    req.app.get('io')?.emit('clinic:inventory-updated');

    return res.status(200).json({
      success: true,
      message: `${
        savedRequisition.status === 'Received'
          ? 'Receipt confirmed. Requisition completed and dispensary stock updated.'
          : 'Partial receipt confirmed. Dispensary stock updated.'
      }${auditWarning}`,
      data: savedRequisition,
      transaction: savedTransaction,
    });
  } catch (error) {
    return transactionFailure(res, error, 'confirm store requisition receipt');
  }
};