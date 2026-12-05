import express from 'express';
import {
  getContactMessage,
  listContactMessages,
  submitContactMessage,
  updateContactMessageStatus,
} from '../controller/contactController.js';
import verifyUser, { isAdmin } from '../middleware/authmiddleware.js';
import contactSubmissionRateLimit from '../middleware/contactSubmissionRateLimit.js';

const router = express.Router();

router.post('/', contactSubmissionRateLimit, submitContactMessage);
router.get('/', verifyUser, isAdmin, listContactMessages);
router.get('/:id', verifyUser, isAdmin, getContactMessage);
router.patch('/:id/status', verifyUser, isAdmin, updateContactMessageStatus);

export default router;
