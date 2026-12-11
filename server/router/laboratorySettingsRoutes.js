import { Router } from 'express';
import verifyUser from '../middleware/authmiddleware.js';
import { requireLabSettingsAccess } from '../middleware/examinationRoomAuthorization.js';
import {
  getLaboratorySettings,
  saveLaboratorySettings,
} from '../controller/laboratorySettingsController.js';

const router = Router();

router.use(verifyUser, requireLabSettingsAccess());
router.get('/settings', getLaboratorySettings);
router.put('/settings', saveLaboratorySettings);

export default router;
