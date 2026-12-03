import { Router } from 'express';
import verifyUser from '../middleware/authmiddleware.js';
import { requireCardRoomAccess } from '../middleware/cardRoomAuthorization.js';
import { requireClinicPermissions } from '../middleware/requireClinicPermissions.js';
import {
  getIndividualFolderAndCardById,
  getIndividualFolderAndCardList,
  updateIndividualFolderAndCardDetails,
} from '../controller/individualFolderAndCardController.js';

const router = Router();

router.use(verifyUser);
router.get('/', requireCardRoomAccess(), requireClinicPermissions('patients:view'), getIndividualFolderAndCardList);
router.get('/:id', requireCardRoomAccess(), requireClinicPermissions('patients:view'), getIndividualFolderAndCardById);
router.patch('/:id', requireCardRoomAccess(), requireClinicPermissions('patients:edit'), updateIndividualFolderAndCardDetails);

export default router;
