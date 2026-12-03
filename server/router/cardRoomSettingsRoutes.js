import { Router } from 'express';
import verifyUser from '../middleware/authmiddleware.js';
import { requireCardRoomAccess } from '../middleware/cardRoomAuthorization.js';
import { requireClinicPermissions } from '../middleware/requireClinicPermissions.js';
import {
  getCardRoomSettings,
  resetCardRoomSettingsToDefault,
  updateCardRoomSettings,
} from '../controller/cardRoomSettingsController.js';

const router = Router();

router.use(verifyUser, requireCardRoomAccess());
router.get('/', requireClinicPermissions('patients:view'), getCardRoomSettings);
router.put('/', requireClinicPermissions('patients:edit'), updateCardRoomSettings);
router.post('/reset', requireClinicPermissions('patients:edit'), resetCardRoomSettingsToDefault);

export default router;
