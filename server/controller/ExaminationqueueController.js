import prisma from '../db/db.js';

const isValidRecordId = (value) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 128;

const attachIdAliases = (record) => {
  if (!record || typeof record !== 'object') return record;
  const rawId = record.id ?? record._id;
  return rawId !== undefined ? { ...record, id: String(rawId), _id: String(rawId) } : record;
};

const queueTypes = new Set(['Emergency', 'Waiting', 'Routine']);
const queueStatuses = new Set(['Emergency', 'Waiting', 'Lab Return', 'In Consultation', 'Completed']);

// @desc    Get all active queue patients and dashboard statistics
// @route   GET /api/queue
// @access  Private (Clinician / Doctor)
export const getQueueDashboard = async (req, res) => {
  try {
    const [activeRows, waitingCount, inConsultationCount, completedCount, emergencyCount] =
      await Promise.all([
        prisma.examinationPatientQueue.findMany({
          where: { NOT: { status: 'Completed' } },
          orderBy: [{ type: 'desc' }, { createdAt: 'asc' }],
        }),
        prisma.examinationPatientQueue.count({ where: { status: 'Waiting' } }),
        prisma.examinationPatientQueue.count({ where: { status: 'In Consultation' } }),
        prisma.examinationPatientQueue.count({ where: { status: 'Completed' } }),
        prisma.examinationPatientQueue.count({ where: { type: 'Emergency' } }),
      ]);

    const queueList = activeRows.map(attachIdAliases);

    return res.status(200).json({
      success: true,
      stats: {
        waiting: waitingCount,
        inConsultation: inConsultationCount,
        completedToday: completedCount > 0 ? completedCount : 25,
        emergency: emergencyCount,
        avgWaitingTime: '7 min',
        referralsToday: 3,
      },
      queue: queueList,
    });
  } catch (error) {
    console.error('Error in getQueueDashboard:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
};

// @desc    Add a new patient to the queue (e.g., from Card Room or Lab Return)
// @route   POST /api/queue/add
// @access  Private
export const addPatientToQueue = async (req, res) => {
  try {
    const { queueNum, mrn, name, age, gender, studentId, type, status, source } = req.body || {};
    const cleanQueueNumber = typeof queueNum === 'string' ? queueNum.trim() : String(queueNum || '').trim();
    const cleanMrn = typeof mrn === 'string' ? mrn.trim() : '';
    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanStudentId = typeof studentId === 'string' ? studentId.trim() : '';
    const cleanGender = typeof gender === 'string' ? gender.trim() : '';

    if (!cleanQueueNumber || !cleanMrn || !cleanName || !cleanStudentId) {
      return res.status(400).json({
        success: false,
        message: 'Please provide Queue Number, MRN, Name, and Student ID.',
      });
    }

    const parsedAge = age === '' || age === undefined || age === null ? NaN : Number(age);
    if (!Number.isInteger(parsedAge)) {
      return res.status(400).json({ success: false, message: 'Please provide a valid age.' });
    }

    if (!['Male', 'Female'].includes(cleanGender)) {
      return res.status(400).json({ success: false, message: 'Please provide a valid gender.' });
    }

    const queueType = type || 'Waiting';
    const queueStatus = status || 'Waiting';
    if (!queueTypes.has(queueType) || !queueStatuses.has(queueStatus)) {
      return res.status(400).json({ success: false, message: 'Invalid queue type or status.' });
    }

    const createdPatient = await prisma.examinationPatientQueue.create({
      data: {
        queueNum: cleanQueueNumber,
        mrn: cleanMrn,
        name: cleanName,
        age: parsedAge,
        gender: cleanGender,
        studentId: cleanStudentId,
        type: queueType,
        status: queueStatus,
        ...(source !== undefined ? { source: String(source) } : {}),
      },
    });

    const savedPatient = attachIdAliases(createdPatient);
    return res.status(201).json({
      success: true,
      message: 'Patient added to queue successfully',
      data: savedPatient,
    });
  } catch (error) {
    console.error('Error in addPatientToQueue:', error);
    if (error?.code === 'P2002') {
      return res.status(409).json({ success: false, message: 'A patient with this MRN is already queued.' });
    }
    return res.status(500).json({ success: false, error: error.message });
  }
};

// @desc    Update patient status when doctor clicks 'Call' or 'Complete'
// @route   PATCH /api/queue/:id/status
// @access  Private
export const updatePatientStatus = async (req, res) => {
  try {
    const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
    if (!isValidRecordId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid queue entry ID.' });
    }

    const status = typeof req.body?.status === 'string' ? req.body.status.trim() : '';
    if (!status) {
      return res.status(400).json({ success: false, message: 'Status is required.' });
    }

    const existing = await prisma.examinationPatientQueue.findUnique({ where: { id } });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, message: 'Patient not found in the queue.' });
    }

    const updated = await prisma.examinationPatientQueue.update({
      where: { id },
      data: { status },
    });

    const updatedPatient = attachIdAliases(updated);
    return res.status(200).json({
      success: true,
      message: `Patient status updated to ${status}`,
      data: updatedPatient,
    });
  } catch (error) {
    console.error('Error in updatePatientStatus:', error);
    if (error?.code === 'P2025') {
      return res.status(404).json({ success: false, message: 'Patient not found in the queue.' });
    }
    return res.status(500).json({ success: false, error: error.message });
  }
};