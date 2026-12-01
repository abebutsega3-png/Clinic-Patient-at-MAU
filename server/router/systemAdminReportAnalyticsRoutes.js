import express from 'express';
import verifyUser, { isAdmin } from '../middleware/authmiddleware.js';
import {
  generateReport,
  getAuditLogsReport,
  getClinicHeads,
  getClinicReportBySlug,
  getDepartments,
  getSentReportById,
  getUserActivityReport,
  listSentReports,
  sendReportToClinicHead,
} from '../controller/systemAdminReportAnalyticsController.js';

const router = express.Router();

router.get('/admin/reports/departments', verifyUser, isAdmin, getDepartments);
router.get('/admin/reports/clinic-heads', verifyUser, isAdmin, getClinicHeads);
router.get('/admin/reports/user-activity', verifyUser, isAdmin, getUserActivityReport);
router.get('/admin/reports/audit-logs', verifyUser, isAdmin, getAuditLogsReport);
router.get('/admin/reports/clinic/:slug', verifyUser, isAdmin, getClinicReportBySlug);
router.post('/admin/reports/generate', verifyUser, isAdmin, generateReport);
router.post('/admin/reports/send-to-clinic-head', verifyUser, isAdmin, sendReportToClinicHead);
router.get('/admin/reports/sent', verifyUser, listSentReports);
router.get('/admin/reports/sent/:id', verifyUser, getSentReportById);

export default router;
