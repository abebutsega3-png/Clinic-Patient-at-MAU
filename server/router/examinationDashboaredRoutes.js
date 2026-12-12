import { Router } from 'express';
import verifyUser from '../middleware/authmiddleware.js';
import { requireClinicPermissions } from '../middleware/requireClinicPermissions.js';
import {
  requireExaminationOrLabAccess,
  requireExaminationRoomAccess,
  requireLabProcessingAccess,
} from '../middleware/examinationRoomAuthorization.js';
import {
  getExaminationDashboard,
  getExaminationLabRequests,
  getExaminationReferrals,
  getExaminationPatientHistory,
  getInjectionDressingQueue,
  getPrescriptionMedicineAvailability,
  listExaminationQueue,
  approveLabResults,
  saveExaminationDraft,
  searchExaminationPatients,
  sendInjectionDressingOrders,
  submitPrescription,
  submitExamination,
  updateInjectionDressingQueue,
  updateLabProcessingStatus,
  updateExaminationQueue,
} from '../controller/examinationdasboaredController.js';
import {
  acknowledgeExaminationLabResult,
  getAggregatedLabReport,
  getCompletedLabLogbook,
  resendCompletedLabResults,
  saveLabRegisterEntries,
  submitLabResults,
} from '../controller/laboratoryController.js';
import {
  getExaminationReports,
  sendExaminationReportToClinicHead,
} from '../controller/examinationReportsController.js';
import {
  listCardRoomTransfers,
  listFolderCardReturnItems,
  routeVisitToFolderCardReturn,
  sendToCardRoom,
} from '../controller/examinationCardRoomController.js';
import { addCardRoomClinicalNote } from '../controller/cardRoomController.js';

const router = Router();

const getLabRequests = (req, res, next) => (
  req.query?.history === 'true'
    ? getCompletedLabLogbook(req, res, next)
    : getExaminationLabRequests(req, res, next)
);

router.use(verifyUser);
router.get('/dashboard', requireExaminationRoomAccess(), getExaminationDashboard);
router.get('/lab-requests', requireExaminationOrLabAccess(), getLabRequests);
router.get('/lab-logbook', requireExaminationOrLabAccess(), getCompletedLabLogbook);
router.get('/lab-report', requireExaminationOrLabAccess(), getAggregatedLabReport);
router.get('/referrals', requireExaminationRoomAccess(), getExaminationReferrals);
router.get('/reports', requireExaminationRoomAccess(), getExaminationReports);
router.post('/reports/send-to-clinic-head', requireExaminationRoomAccess(), sendExaminationReportToClinicHead);
router.post('/send-to-card-room', requireExaminationRoomAccess(), sendToCardRoom);
router.get('/folder-card-return', requireExaminationRoomAccess(), listFolderCardReturnItems);
router.post('/visits/:visitId/folder-card-return', requireExaminationRoomAccess(), routeVisitToFolderCardReturn);
router.get('/card-room-transfers', requireExaminationRoomAccess(), listCardRoomTransfers);
router.get('/queue', requireExaminationRoomAccess(), listExaminationQueue);
router.patch('/queue/:id', requireExaminationRoomAccess(), updateExaminationQueue);
router.get('/patients', requireExaminationRoomAccess(), searchExaminationPatients);
router.get('/patients/:id/history', requireExaminationRoomAccess(), requireClinicPermissions('clinical_records:view'), getExaminationPatientHistory);
router.post('/patients/:id/clinical-notes', requireExaminationRoomAccess(), requireClinicPermissions('clinical_records:create'), addCardRoomClinicalNote);
router.get('/medicines/availability', requireExaminationRoomAccess(), getPrescriptionMedicineAvailability);
router.patch('/visits/:visitId/examination/draft', requireExaminationRoomAccess(), saveExaminationDraft);
router.post(
  '/visits/:visitId/injection-dressing-orders',
  requireExaminationRoomAccess(),
  requireClinicPermissions('injection_dressing:create'),
  sendInjectionDressingOrders,
);
router.get('/injection-dressing/queue', requireClinicPermissions('injection_dressing:view'), getInjectionDressingQueue);
router.patch(
  '/injection-dressing/queue/:id',
  requireClinicPermissions('injection_dressing:process'),
  updateInjectionDressingQueue,
);
router.post('/visits/:visitId/prescriptions', requireExaminationRoomAccess(), submitPrescription);
router.post('/visits/:visitId/examination', requireExaminationRoomAccess(), submitExamination);
router.patch('/visits/:visitId/lab-status', requireLabProcessingAccess(), updateLabProcessingStatus);
router.put('/visits/:visitId/lab-results', requireLabProcessingAccess(), submitLabResults);
router.post('/visits/:visitId/lab-results/approve', requireLabProcessingAccess(), approveLabResults);
router.post(
  '/visits/:visitId/lab-results/acknowledge',
  requireExaminationRoomAccess(),
  acknowledgeExaminationLabResult,
);
router.post('/visits/:visitId/lab-results/resend', requireLabProcessingAccess(), resendCompletedLabResults);
router.put('/lab-register', requireLabProcessingAccess(), saveLabRegisterEntries);

export default router;