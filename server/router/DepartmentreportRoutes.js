import express from 'express';
import { getReports, updateReportStatus } from '../controller/DepartmentreportController.js';

const router = express.Router();

router.get('/', getReports);
router.patch('/:id/status', updateReportStatus);

export default router;
