import prisma from '../db/db.js';

const attachIdAliases = (record) => {
  if (!record || typeof record !== 'object') return record;
  const rawId = record.id ?? record._id;
  return rawId !== undefined ? { ...record, id: String(rawId), _id: String(rawId) } : record;
};

// @desc    Create a new lab request and add patient to lab queue
export const createLabRequest = async (req, res) => {
  try {
    const { patientId, mrn, studentId, patientName, age, gender, requestBy, tests } = req.body || {};

    const parsedAge =
      age === '' || age === undefined || age === null || Number.isNaN(Number(age))
        ? null
        : Number(age);

    const createdRequest = await prisma.labRequest.create({
      data: {
        ...(patientId !== undefined ? { patientId: String(patientId).trim() } : {}),
        ...(mrn !== undefined ? { mrn: String(mrn).trim() } : {}),
        ...(studentId !== undefined ? { studentId: String(studentId).trim() } : {}),
        ...(patientName !== undefined ? { patientName: String(patientName).trim() } : {}),
        ...(parsedAge !== null ? { age: parsedAge } : {}),
        ...(gender !== undefined ? { gender } : {}),
        ...(requestBy !== undefined ? { requestBy: String(requestBy).trim() } : {}),
        ...(tests !== undefined ? { tests } : {}),
        status: 'Pending',
      },
    });

    if (studentId) {
      await prisma.examinationPatientQueue.updateMany({
        where: { studentId: String(studentId).trim() },
        data: { status: 'Waiting for Lab' },
      });
    }

    const savedRequest = attachIdAliases(createdRequest);
    return res.status(201).json({
      success: true,
      message: 'Laboratory request submitted successfully and sent to lab queue.',
      data: savedRequest,
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};

// @desc    Get lab requests by patient or status
export const getLabRequests = async (req, res) => {
  try {
    const requests = await prisma.labRequest.findMany({
      orderBy: { createdAt: 'desc' },
    });
    const formatted = requests.map(attachIdAliases);
    return res.status(200).json({ success: true, count: formatted.length, data: formatted });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};