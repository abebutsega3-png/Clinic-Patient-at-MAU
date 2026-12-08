import { Router } from 'express';
import verifyUser from '../middleware/authmiddleware.js';
import { requireCardRoomAccess } from '../middleware/cardRoomAuthorization.js';
import { requireClinicPermissions } from '../middleware/requireClinicPermissions.js';
import {
  createCardRoomPatient,
  addCardRoomClinicalNote,
  getNextCardRoomMedicalRecordNumber,
  getCardRoomPatientHistory,
  routeReturningCardRoomPatient,
  routeCardRoomQueue,
  searchReturningCardRoomPatients,
  createCardRoomVisit,
  getCardRoomDashboard,
  getCardRoomNotifications,
  getCardRoomPatient,
  getCardRoomPatientClinicalRecords,
  getCardRoomProfile,
  getCardRoomReports,
  listCardRoomPatients,
  listCardRoomQueue,
  listCardRoomVisits,
  updateCardRoomPatient,
  updateCardRoomQueue,
  submitCardRoomReport,
} from '../controller/cardRoomController.js';
import {
  listCardRoomTransfers,
  markCardRoomTransferReceived,
} from '../controller/examinationCardRoomController.js';

const router = Router();

router.use(verifyUser);

router.get('/dashboard', requireCardRoomAccess(), getCardRoomDashboard);
router.get('/examination-transfers', requireCardRoomAccess(), listCardRoomTransfers);
router.patch('/examination-transfers/:id/receive', requireCardRoomAccess(), markCardRoomTransferReceived);
router.get('/patients/next-mrn', requireCardRoomAccess(), requireClinicPermissions('patients:create'), getNextCardRoomMedicalRecordNumber);
router.get('/patients/search', requireCardRoomAccess(), requireClinicPermissions('patients:view'), searchReturningCardRoomPatients);
router.get('/patients/:id/history', requireCardRoomAccess(), requireClinicPermissions('patients:view'), getCardRoomPatientHistory);
router.post('/patients/:id/clinical-notes', requireCardRoomAccess(), requireClinicPermissions('clinical_records:create'), addCardRoomClinicalNote);
router.post('/patients/:id/route', requireCardRoomAccess(), requireClinicPermissions('patients:create'), routeReturningCardRoomPatient);
router.get('/patients', requireCardRoomAccess(), requireClinicPermissions('patients:view'), listCardRoomPatients);
router.post('/patients', requireCardRoomAccess(), requireClinicPermissions('patients:create'), createCardRoomPatient);
router.get('/patients/:id/clinical-records', requireClinicPermissions('patients:view', 'clinical_records:view'), getCardRoomPatientClinicalRecords);
router.get('/patients/:id', requireCardRoomAccess(), requireClinicPermissions('patients:view'), getCardRoomPatient);
router.patch('/patients/:id', requireCardRoomAccess(), requireClinicPermissions('patients:edit'), updateCardRoomPatient);
router.get('/visits', requireCardRoomAccess(), listCardRoomVisits);
router.post('/visits', requireCardRoomAccess(), createCardRoomVisit);
router.get('/queue', requireCardRoomAccess(), listCardRoomQueue);
router.patch('/queue/:id/route', requireCardRoomAccess(), routeCardRoomQueue);
router.patch('/queue/:id/status', requireCardRoomAccess(), updateCardRoomQueue);
router.patch('/queue/:id', requireCardRoomAccess(), updateCardRoomQueue);
router.get('/reports', requireCardRoomAccess(), requireClinicPermissions('reports:own:view'), getCardRoomReports);
router.post('/reports/submit', requireCardRoomAccess(), requireClinicPermissions('reports:own:export'), submitCardRoomReport);
router.get('/notifications', requireCardRoomAccess(), getCardRoomNotifications);
router.get('/profile', requireCardRoomAccess(), getCardRoomProfile);
export default router;
