import { Router } from 'express';
import {
  getPendingOrders,
  dispensePrescription,
  getDispensingHistory
} from '../controller/Prescriptions & DispensingController.js';

const router = Router();
router.get('/pending-orders', getPendingOrders);
router.post('/dispense/:id', dispensePrescription);
router.get('/history', getDispensingHistory);

export default router;