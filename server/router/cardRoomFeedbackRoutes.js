import { Router } from 'express';
import verifyUser from '../middleware/authmiddleware.js';
import { requireCardRoomAccess } from '../middleware/cardRoomAuthorization.js';
import {
  createCardRoomFeedback,
  getCardRoomFeedbackList,
  respondAndUpdateFeedbackStatus,
} from '../controller/cardRoomFeedbackController.js';

const router = Router();

router.use(verifyUser, requireCardRoomAccess());
router.get('/', getCardRoomFeedbackList);
router.post('/', createCardRoomFeedback);
router.patch('/:id/respond', respondAndUpdateFeedbackStatus);

export default router;
