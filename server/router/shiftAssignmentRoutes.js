import express from 'express';
import verifyUser, { isClinicHead } from '../middleware/authmiddleware.js';
import {
  cancelShiftAssignment,
  createShiftAssignment,
  getAvailableShifts,
  getAvailableStaff,
  getShiftAssignment,
  listShiftAssignments,
  updateShiftAssignment,
} from '../controller/shiftAssignmentController.js';
import { getShiftManagementHistory } from '../controller/shiftHistoryController.js';

const router = express.Router();

router.use(verifyUser, isClinicHead);
router.get('/available-staff', getAvailableStaff);
router.get('/available-shifts', getAvailableShifts);
router.get('/history', getShiftManagementHistory);
router.get('/', listShiftAssignments);
router.post('/', createShiftAssignment);
router.get('/:id', getShiftAssignment);
router.put('/:id', updateShiftAssignment);
router.patch('/:id/cancel', cancelShiftAssignment);

export default router;
