import { Router } from 'express';
import verifyUser, { isClinicHead } from '../middleware/authmiddleware.js';
import { checkInToWork } from '../controller/myAttendanceController.js';
import { getTodayAttendance } from '../controller/Staff and rosterController.js';

const router = Router();

// 1. ሰራተኛው መገኘቱን ሲመዘገብ (Check-in)
router.post('/check-in', verifyUser, checkInToWork);

// 2. የክሊኒክ ኃላፊው የዛሬውን መገኘት (Today's Attendance) በሙሉ ወይም በዲፓርትመንት ማጣሪያ ሲጠይቅ
router.get('/today', verifyUser, isClinicHead, getTodayAttendance);

export default router;