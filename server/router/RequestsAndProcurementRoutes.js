import { Router } from 'express';
import {
  getCardRoomRequests,
  createRequest,
} from '../controller/RequestsAndProcurementController.js';

const router = Router();

router.get('/', getCardRoomRequests);
router.post('/', createRequest);

export default router;