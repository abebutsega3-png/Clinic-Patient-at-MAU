import { Router } from 'express';
import verifyUser from '../middleware/authmiddleware.js';
import { requireClinicPermissions } from '../middleware/requireClinicPermissions.js';
import {
  createEmergencyLabRequest,
  createEmergencyPrescription,
  createEmergencyProcedure,
  createEmergencyReferral,
  getEmergencyDashboard,
  getEmergencyLabResults,
  getEmergencyHistory,
  getEmergencyQueue,
  registerEmergencyArrival,
  updateEmergencyExamination,
  updateEmergencyTreatment,
  updateEmergencyTriage,
} from '../controller/emergencyController.js';
import { acknowledgeEmergencyLabResult } from '../controller/laboratoryController.js';
import { getExaminationPatientHistory } from '../controller/examinationdasboaredController.js';
import { addCardRoomClinicalNote } from '../controller/cardRoomController.js';

const router = Router();

router.use(verifyUser);
router.get('/dashboard', requireClinicPermissions('emergency_care:view'), getEmergencyDashboard);
router.get('/queue', requireClinicPermissions('emergency_care:view'), getEmergencyQueue);
router.get('/lab-results', requireClinicPermissions('emergency_care:view'), getEmergencyLabResults);
router.get('/history', requireClinicPermissions('emergency_care:view'), getEmergencyHistory);
router.get('/patients/:id/history', requireClinicPermissions('emergency_care:view', 'clinical_records:view'), getExaminationPatientHistory);
router.post('/patients/:id/clinical-notes', requireClinicPermissions('emergency_care:process', 'clinical_records:create'), addCardRoomClinicalNote);
router.post('/visits', requireClinicPermissions('emergency_care:create'), registerEmergencyArrival);
router.patch('/visits/:visitId/triage', requireClinicPermissions('emergency_care:process'), updateEmergencyTriage);
router.patch('/visits/:visitId/examination', requireClinicPermissions('emergency_care:process'), updateEmergencyExamination);
router.patch('/visits/:visitId/treatment', requireClinicPermissions('emergency_care:process'), updateEmergencyTreatment);
router.post('/visits/:visitId/lab-requests', requireClinicPermissions('emergency_care:process', 'lab_requests:create'), createEmergencyLabRequest);
router.post(
  '/visits/:visitId/lab-results/acknowledge',
  requireClinicPermissions('emergency_care:process'),
  acknowledgeEmergencyLabResult,
);
router.post('/visits/:visitId/prescriptions', requireClinicPermissions('emergency_care:process', 'prescriptions:create'), createEmergencyPrescription);
router.post('/visits/:visitId/procedures', requireClinicPermissions('emergency_care:process', 'injection_dressing:create'), createEmergencyProcedure);
router.post('/visits/:visitId/referrals', requireClinicPermissions('emergency_care:process', 'referrals:create'), createEmergencyReferral);

export default router;
