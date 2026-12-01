import express from 'express';
import {
    createDepartment,
    deleteDepartment,
    getDepartmentStaff,
    getDepartments,
    getShiftAssignmentDepartments,
    updateDepartment,
    updateDepartmentStatus,
} from '../controller/departmentController.js';
import verifyUser, { isAdmin, isClinicHead } from '../middleware/authmiddleware.js';

const router = express.Router();

router.get('/shift-options', verifyUser, isClinicHead, getShiftAssignmentDepartments);
router.use(verifyUser, isAdmin);
router.get('/staff', getDepartmentStaff);
router.get('/', getDepartments);
router.post('/', createDepartment);

router.put('/:id', updateDepartment);
router.patch('/:id/status', updateDepartmentStatus);
router.delete('/:id', deleteDepartment);

export default router;