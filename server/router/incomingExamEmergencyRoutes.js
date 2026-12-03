import { Router } from 'express';
import verifyUser from '../middleware/authmiddleware.js';
import { requireCardRoomAccess } from '../middleware/cardRoomAuthorization.js';
import { requireClinicPermissions } from '../middleware/requireClinicPermissions.js';
import {
  confirmIncomingExamEmergencyHandover,
  flagIncomingExamEmergencyIssue,
  getIncomingExamEmergencyList,
} from '../controller/incomingExamEmergencyController.js';

const router = Router();

router.use(verifyUser, requireCardRoomAccess());
router.get('/', requireClinicPermissions('patients:view'), getIncomingExamEmergencyList);
router.patch('/:visitId/confirm', confirmIncomingExamEmergencyHandover);
router.patch('/:visitId/flag-issue', flagIncomingExamEmergencyIssue);

export default router;
