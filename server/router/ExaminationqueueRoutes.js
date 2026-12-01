import express from 'express';
import {
  getQueueDashboard,
  addPatientToQueue,
  updatePatientStatus,
} from '../controller/ExaminationqueueController.js';

const router = express.Router();

// GET all queue items and stats
router.get('/', getQueueDashboard);

// POST new patient to queue
router.post('/add', addPatientToQueue);

// PATCH status (Call / Complete)
router.patch('/:id/status', updatePatientStatus);

export default router;