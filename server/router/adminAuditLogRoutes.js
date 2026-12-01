import express from 'express';
import {
  exportAdminAuditLogs,
  getAdminAuditLogDetails,
  getAdminAuditLogSummary,
  getAdminAuditLogs,
} from '../controller/adminAuditLogController.js';
import verifyUser, { isAdmin } from '../middleware/authmiddleware.js';

const router = express.Router();

router.get('/audit-logs/export', verifyUser, isAdmin, exportAdminAuditLogs);
router.get('/audit-logs/summary', verifyUser, isAdmin, getAdminAuditLogSummary);
router.get('/audit-logs/:id', verifyUser, isAdmin, getAdminAuditLogDetails);
router.get('/audit-logs', verifyUser, isAdmin, getAdminAuditLogs);

export default router;
