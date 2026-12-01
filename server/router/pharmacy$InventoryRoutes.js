import { Router } from 'express';
import {
  getPharmacyOverview,
  getDispensingReport,
} from '../controller/pharmacy $InventoryController.js';
import verifyUser, { isClinicHead } from '../middleware/authmiddleware.js';

const router = Router();
router.get('/overview', verifyUser, isClinicHead, getPharmacyOverview);
router.get('/dispensing-report', verifyUser, isClinicHead, getDispensingReport);

export default router;