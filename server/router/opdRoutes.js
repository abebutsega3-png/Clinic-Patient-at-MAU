import express from 'express';
import {
  getOpdRegister,
  createOpdRecord,
  getOpdRecordById,
} from '../controller/opdController.js';

const router = express.Router();

router.get('/', getOpdRegister);
router.post('/', createOpdRecord);
router.get('/:id', getOpdRecordById);

export default router;
