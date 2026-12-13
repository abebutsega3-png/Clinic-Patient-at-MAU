import express from 'express';
import verifyUser, { isClinicHead } from '../middleware/authmiddleware.js';
import {
  createShiftRequest,
  createClinicHeadShiftRequest,
  decideShiftRequest,
  getClinicHeadShiftRequestOptions,
  getShiftRequestOptions,
  listMyShiftRequests,
  listShiftRequests,
} from '../controller/shiftRequestController.js';

const router = express.Router();

router.get('/options', verifyUser, getShiftRequestOptions);
router.get('/head/options', verifyUser, isClinicHead, getClinicHeadShiftRequestOptions);
router.get('/mine', verifyUser, listMyShiftRequests);
router.post('/', verifyUser, createShiftRequest);
router.post('/head', verifyUser, isClinicHead, createClinicHeadShiftRequest);
router.get('/', verifyUser, isClinicHead, listShiftRequests);
router.patch('/:id/decision', verifyUser, isClinicHead, decideShiftRequest);

export default router;
