import { Router } from 'express';
import verifyUser from '../middleware/authmiddleware.js';
import { requireCardRoomAccess } from '../middleware/cardRoomAuthorization.js';
import {
  getMyCardRoomAttendance,
  markCardRoomAttendanceAbsent,
  markCardRoomAttendanceCheckOut,
  markCardRoomAttendancePresent,
} from '../controller/cardRoomAttendanceController.js';

const router = Router();

router.use(verifyUser, requireCardRoomAccess());

router.get('/me', getMyCardRoomAttendance);
router.post('/check-in', markCardRoomAttendancePresent);
router.post('/check-out', markCardRoomAttendanceCheckOut);
router.post('/absent', markCardRoomAttendanceAbsent);

export default router;
