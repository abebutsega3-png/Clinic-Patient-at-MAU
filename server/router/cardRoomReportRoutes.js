import { Router } from 'express';
import verifyUser from '../middleware/authmiddleware.js';
import { requireCardRoomAccess } from '../middleware/cardRoomAuthorization.js';
import { requireClinicPermissions } from '../middleware/requireClinicPermissions.js';
import {
  getCardRoomReportData,
  submitCardRoomReportToClinicHead,
} from '../controller/cardRoomReportController.js';

const router = Router();
const newReportParams = ['preset', 'from', 'to'];

const skipLegacyReportRequests = (req, res, next) => {
  const isNewReportRequest = newReportParams.some((parameter) =>
    Object.prototype.hasOwnProperty.call(req.query || {}, parameter)
  );
  return isNewReportRequest ? next() : next('router');
};

const normalizeRole = (role) =>
  String(role || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');

const requireCardRoomReportAccess = (req, res, next) => {
  const activeRole = normalizeRole(req.user?.activeRole || req.user?.role);
  if (activeRole === 'clinic head' || activeRole === 'clinic student head') {
    return requireClinicPermissions('reports:all:view')(req, res, next);
  }

  return requireCardRoomAccess()(req, res, (error) => {
    if (error) return next(error);
    return requireClinicPermissions('reports:own:view', 'patients:view')(req, res, next);
  });
};

router.get(
  '/',
  skipLegacyReportRequests,
  verifyUser,
  requireCardRoomReportAccess,
  getCardRoomReportData
);

router.post(
  '/submit',
  verifyUser,
  requireCardRoomReportAccess,
  requireClinicPermissions('reports:own:export'),
  submitCardRoomReportToClinicHead
);

export default router;
