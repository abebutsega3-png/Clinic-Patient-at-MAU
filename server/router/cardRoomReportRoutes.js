import { Router } from 'express';
import verifyUser from '../middleware/authmiddleware.js';
import { requireCardRoomAccess } from '../middleware/cardRoomAuthorization.js';
import { requireClinicPermissions } from '../middleware/requireClinicPermissions.js';
import { getCardRoomReportData } from '../controller/cardRoomReportController.js';

const router = Router();
const newReportParams = ['preset', 'from', 'to', 'room', 'visit_type', 'department', 'handover_status'];

const skipLegacyReportRequests = (req, res, next) => {
  const isNewReportRequest = newReportParams.some((parameter) =>
    Object.prototype.hasOwnProperty.call(req.query || {}, parameter)
  );
  return isNewReportRequest ? next() : next('router');
};

router.get(
  '/',
  skipLegacyReportRequests,
  verifyUser,
  requireCardRoomAccess(),
  requireClinicPermissions('reports:own:view', 'patients:view'),
  getCardRoomReportData
);

export default router;
