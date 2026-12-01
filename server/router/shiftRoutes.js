import express from 'express';
import verifyUser, { isClinicHead } from '../middleware/authmiddleware.js';
import {
  createShift,
  getShiftById,
  getShifts,
  updateShift,
  updateShiftStatus,
} from '../controller/shiftController.js';

const router = express.Router();

router.use(verifyUser, isClinicHead);
router.get('/', getShifts);
router.post('/', createShift);
router.get('/:id', getShiftById);
router.put('/:id', updateShift);
router.patch('/:id/status', updateShiftStatus);

export default router;
