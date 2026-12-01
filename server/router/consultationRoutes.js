import { Router } from 'express';
import {
  getConsultation,
  completeConsultation,
} from '../controller/consultationController.js';

const router = Router();
router.get('/:id', getConsultation);
router.post('/:id/complete', completeConsultation);

export default router;