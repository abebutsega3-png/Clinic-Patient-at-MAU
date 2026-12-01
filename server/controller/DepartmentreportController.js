import prisma from '../db/db.js';

const isValidId = (id) =>
  typeof id === 'string' && id.trim().length > 0 && id.trim().length <= 128;

const formatReport = (report) => ({
  ...report,
  id: String(report.id),
  _id: String(report.id),
});

export const getReports = async (req, res) => {
  try {
    const { department, reportType, status } = req.query || {};
    const where = {
      ...(department && department !== 'All Departments'
        ? { department: String(department).trim() }
        : {}),
      ...(reportType && reportType !== 'All Report Types'
        ? { reportType: String(reportType).trim() }
        : {}),
      ...(status && status !== 'All Statuses' ? { status: String(status).trim() } : {}),
    };

    const reports = await prisma.departmentReport.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });

    return res.status(200).json({
      success: true,
      count: reports.length,
      data: reports.map(formatReport),
    });
  } catch (error) {
    console.error('Failed to load department reports:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
};

export const updateReportStatus = async (req, res) => {
  const id = typeof req.params?.id === 'string' ? req.params.id.trim() : '';
  if (!isValidId(id)) {
    return res.status(400).json({ success: false, message: 'Report ID is invalid.' });
  }

  const nextStatus = typeof req.body?.status === 'string' ? req.body.status.trim() : '';
  if (!nextStatus) {
    return res.status(400).json({ success: false, message: 'Report status is required.' });
  }

  try {
    const updatedReport = await prisma.departmentReport.update({
      where: { id },
      data: { status: nextStatus },
    });

    return res.status(200).json({ success: true, data: formatReport(updatedReport) });
  } catch (error) {
    console.error('Failed to update department report status:', error);
    if (error?.code === 'P2025') {
      return res.status(404).json({ success: false, message: 'Report not found' });
    }
    return res.status(500).json({ success: false, error: error.message });
  }
};