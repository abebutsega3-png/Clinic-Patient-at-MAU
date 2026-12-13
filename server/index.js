import dotenv from 'dotenv';
import express from 'express';
import cors from 'cors';
import http from 'http';
import { fileURLToPath } from 'url';
import { connectToDB, disconnectFromDB } from './db/db.js';
import auditMutationMiddleware from './middleware/auditMutationMiddleware.js';
import { Server } from 'socket.io';
import clinicHeadRoutes from './router/ClinicHeadRoutes.js';
import clinicHeadApprovalRoutes from './router/clinicheadapprovalRoutes.js';
import authRoutes from './router/AuthRoutes.js';
import staffRosterRoutes from './router/staffrosterRoutes.js';
import myAttendanceRoutes from './router/myAttendanceRoutes.js';
import clinicHeadPharmacyRoutes from './router/clinicheadPharmacyRoutes.js';
import clinicHeadReportRoutes from './router/clinicheadreportRoutes.js';
import clinicHeadSettingsRoutes from './router/clinicheadSettingsRoutes.js';
import publicClinicRoutes from './router/publicClinicRoutes.js';
import adminDashboardRoutes from './router/adminDashboardRoutes.js';
import adminAuditLogRoutes from './router/adminAuditLogRoutes.js';
import systemAdminReportAnalyticsRoutes from './router/systemAdminReportAnalyticsRoutes.js';
import adminUserRoutes from './router/adminUserRoutes.js';
import rolePermissionRoutes from './router/rolePermissionRoutes.js';
import dispensaryRoutes from './router/dispensaryRoutes.js';
import inventoryRoutes from './router/inventoryRoutes.js';
import storeRequisitionRoutes from './router/StorerequisitionRoutes.js';
import departmentRoutes from './router/departmentRoutes.js';
import masterDataRoutes from './router/masterDataRoutes.js';
import cardRoomRoutes from './router/cardRoomRoutes.js';
import cardRoomAttendanceRoutes from './router/cardRoomAttendanceRoutes.js';
import incomingExamEmergencyRoutes from './router/incomingExamEmergencyRoutes.js';
import individualFolderAndCardRoutes from './router/individualFolderAndCardRoutes.js';
import cardRoomFeedbackRoutes from './router/cardRoomFeedbackRoutes.js';
import cardRoomReportRoutes from './router/cardRoomReportRoutes.js';
import cardRoomSettingsRoutes from './router/cardRoomSettingsRoutes.js';
import examinationRoutes from './router/examinationDashboaredRoutes.js';
import laboratorySettingsRoutes from './router/laboratorySettingsRoutes.js';
import referralLogBookRoutes from './router/referralLogBookRoutes.js';
import emergencyRoutes from './router/emergencyRoutes.js';
import opdRegisterRoutes from './router/opdRegisterRoutes.js';
import staffAnnouncementRoutes from './router/staffAnnouncementRoutes.js';
import shiftRoutes from './router/shiftRoutes.js';
import shiftAssignmentRoutes from './router/shiftAssignmentRoutes.js';
import shiftRequestRoutes from './router/shiftRequestRoutes.js';
import contactRoutes from './router/contactRoutes.js';
import { seedRolesAndPermissions } from './module/seedRolesAndPermissions.js';
import { seedMasterDataDefaults } from './module/masterDataCatalog.js';
import {
  runClinicOperationsAlertCheck,
  runInventoryAlertCheck,
} from './services/inventoryAlertService.js';

dotenv.config({
  path: fileURLToPath(new URL('./.env', import.meta.url)),
});

const app = express();
const httpServer = http.createServer(app);

const io = new Server(httpServer, {
  cors: {
    origin: '*',
  },
});
app.set('io', io);

app.use(cors());
app.use(express.json({ limit: '3mb' }));
app.use(auditMutationMiddleware);

app.use('/api/auth', authRoutes);
app.use('/api/dashboard', clinicHeadRoutes);
app.use('/api/admin/dashboard', adminDashboardRoutes);
app.use('/api/admin', adminAuditLogRoutes);
app.use('/api', systemAdminReportAnalyticsRoutes);
app.use('/api/admin/users', adminUserRoutes);
app.use('/api/roles', rolePermissionRoutes);
app.use('/api/dispensary', dispensaryRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/requisitions', storeRequisitionRoutes);
app.use('/api/departments', departmentRoutes);
app.use('/api/master-data', masterDataRoutes);
app.use('/api/approvals', clinicHeadApprovalRoutes);
app.use('/api/roster', staffRosterRoutes);
app.use('/api/attendance', myAttendanceRoutes);
app.use('/api/pharmacy', clinicHeadPharmacyRoutes);
app.use('/api/reports', clinicHeadReportRoutes);
app.use('/api/clinic-head/settings', clinicHeadSettingsRoutes);
app.use('/api/public/clinic', publicClinicRoutes);
app.use('/api/card-room/attendance', cardRoomAttendanceRoutes);
app.use('/api/card-room/incoming', incomingExamEmergencyRoutes);
app.use('/api/card-room/folders', individualFolderAndCardRoutes);
app.use('/api/card-room/feedback', cardRoomFeedbackRoutes);
app.use('/api/card-room/reports', cardRoomReportRoutes);
app.use('/api/card-room/settings', cardRoomSettingsRoutes);
app.use('/api/card-room', cardRoomRoutes);
app.use('/api/examination', examinationRoutes);
app.use('/api/laboratory', laboratorySettingsRoutes);
app.use('/api/referral-log', referralLogBookRoutes);
app.use('/api/emergency', emergencyRoutes);
app.use('/api/opd', opdRegisterRoutes);
app.use('/api/announcements', staffAnnouncementRoutes);
app.use('/api/shifts', shiftRoutes);
app.use('/api/shift-assignments', shiftAssignmentRoutes);
app.use('/api/shift-requests', shiftRequestRoutes);
app.use('/api/contact', contactRoutes);

app.get('/', (req, res) => {
  res.send('Clinic Management API is running...');
});

app.use((req, res) => {
  res.status(404).json({
    message: `Route not found: ${req.originalUrl}`,
  });
});

app.use((err, req, res, next) => {
  console.error('Server Error:', err.stack || err);

  if (err?.code === 'P2002') {
    return res.status(409).json({
      message: 'A record with this unique value already exists.',
      error: process.env.NODE_ENV === 'production' ? undefined : err.message,
    });
  }

  if (err?.code === 'P2025') {
    return res.status(404).json({
      message: 'Requested record not found.',
      error: process.env.NODE_ENV === 'production' ? undefined : err.message,
    });
  }

  res.status(500).json({
    message: 'Internal Server Error',
    error: process.env.NODE_ENV === 'production' ? undefined : err.message,
  });
});

const PORT = Number(process.env.BACKEND_PORT || process.env.PORT || 5001);
let shuttingDown = false;
let inventoryAlertInterval;

const checkInventoryAlerts = () => {
  void Promise.all([
    runInventoryAlertCheck().catch((error) => {
      console.error('Scheduled inventory alert check failed:', error);
    }),
    runClinicOperationsAlertCheck().catch((error) => {
      console.error('Scheduled Clinic Head operations alert check failed:', error);
    }),
  ]);
};

const formatError = (error) =>
  error instanceof Error ? error.stack || error.message : String(error);

const handleFatalError = async (source, error) => {
  console.error(`${source}:`, formatError(error));
  if (shuttingDown) return;
  shuttingDown = true;
  if (inventoryAlertInterval) clearInterval(inventoryAlertInterval);

  const shutdownTimeout = setTimeout(() => {
    console.error('Graceful shutdown timed out; forcing process exit.');
    process.exit(1);
  }, 10000);

  try {
    await new Promise((resolve) => io.close(resolve));
    await disconnectFromDB();
  } catch (shutdownError) {
    console.error('Error during fatal-error shutdown:', formatError(shutdownError));
  } finally {
    clearTimeout(shutdownTimeout);
    process.exit(1);
  }
};

process.on('uncaughtException', (error) => {
  void handleFatalError('Uncaught exception', error);
});

process.on('unhandledRejection', (reason) => {
  void handleFatalError('Unhandled promise rejection', reason);
});

httpServer.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use.`);
  } else {
    console.error('Unable to start the HTTP server:', error.stack || error);
  }
  process.exitCode = 1;
});

const startServer = async () => {
  try {
    console.log('Connecting to PostgreSQL...');
    await connectToDB();
    console.log('PostgreSQL connection established.');
    await seedRolesAndPermissions();
    await seedMasterDataDefaults();

    checkInventoryAlerts();
    inventoryAlertInterval = setInterval(checkInventoryAlerts, 15 * 60 * 1000);
    inventoryAlertInterval.unref();

    httpServer.listen(PORT, '0.0.0.0', () => {
      console.log(`Server is running on port ${PORT}`);
    });
  } catch (error) {
    console.error('Failed to start server:', formatError(error));
    try {
      await disconnectFromDB();
    } catch (disconnectError) {
      console.error(
        'Failed to close PostgreSQL connection after startup failure:',
        formatError(disconnectError)
      );
    }
    process.exitCode = 1;
  }
};

startServer();