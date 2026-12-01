import { Router } from 'express';
import {
  createLabRequest,
  getLabRequests,
} from '../controller/labController.js';

const router = Router();
router.post('/request', createLabRequest);
router.get('/', getLabRequests);

export default router;