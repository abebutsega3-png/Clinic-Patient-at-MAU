-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('Active', 'Inactive', 'On Leave');

-- CreateEnum
CREATE TYPE "PatientType" AS ENUM ('New Patient', 'Existing Patient');

-- CreateEnum
CREATE TYPE "PatientCategory" AS ENUM ('Student', 'Staff', 'Other Authorized Patient');

-- CreateEnum
CREATE TYPE "VisitType" AS ENUM ('New Visit', 'Follow-up Visit', 'Emergency Visit');

-- CreateEnum
CREATE TYPE "VisitPriority" AS ENUM ('Normal', 'Urgent', 'Emergency');

-- CreateEnum
CREATE TYPE "VisitStatus" AS ENUM ('Registered', 'Waiting', 'Called', 'In Service', 'Routed', 'Sent to Examination', 'Completed', 'Cancelled', 'No-show');

-- CreateEnum
CREATE TYPE "QueueStatus" AS ENUM ('waiting', 'called', 'routed', 'sent_to_examination', 'in_progress', 'completed', 'no_show', 'cancelled');

-- CreateEnum
CREATE TYPE "AttendanceStatus" AS ENUM ('Present', 'Absent', 'Late', 'On Leave', 'Pending Approval');

-- CreateEnum
CREATE TYPE "StaffAttendanceStatus" AS ENUM ('present', 'absent', 'late', 'half_day', 'early_leave');

-- CreateEnum
CREATE TYPE "RosterShift" AS ENUM ('morning', 'afternoon', 'night', 'off', 'leave');

-- CreateEnum
CREATE TYPE "ShiftAssignmentStatus" AS ENUM ('Active', 'Cancelled');

-- CreateEnum
CREATE TYPE "ShiftAssignmentType" AS ENUM ('Regular', 'Temporary');

-- CreateEnum
CREATE TYPE "DayOfWeek" AS ENUM ('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "username" TEXT NOT NULL DEFAULT '',
    "usernameNormalized" TEXT,
    "employeeId" TEXT NOT NULL DEFAULT '',
    "email" TEXT,
    "gender" TEXT NOT NULL DEFAULT '',
    "dateOfBirth" TEXT NOT NULL DEFAULT '',
    "phoneNumber" TEXT NOT NULL DEFAULT '',
    "alternativePhone" TEXT NOT NULL DEFAULT '',
    "position" TEXT NOT NULL DEFAULT '',
    "specialization" TEXT NOT NULL DEFAULT '',
    "licenseNumber" TEXT NOT NULL DEFAULT '',
    "qualification" TEXT NOT NULL DEFAULT '',
    "registration" TEXT NOT NULL DEFAULT '',
    "registrationNo" TEXT NOT NULL DEFAULT '',
    "campus" TEXT NOT NULL DEFAULT 'Main Clinic',
    "dateJoined" TIMESTAMP(3),
    "password" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'Employee',
    "roles" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "activeRole" TEXT,
    "department" TEXT NOT NULL DEFAULT '',
    "departmentId" TEXT,
    "status" "UserStatus" NOT NULL DEFAULT 'Active',
    "onDutyToday" BOOLEAN NOT NULL DEFAULT false,
    "profileImage" TEXT,
    "notificationPreferences" JSONB,
    "displayPreferences" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastLogin" TIMESTAMP(3),
    "failedLoginAttempts" INTEGER NOT NULL DEFAULT 0,
    "loginLockedUntil" TIMESTAMP(3),
    "passwordChangedAt" TIMESTAMP(3),
    "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
    "tokenVersion" INTEGER NOT NULL DEFAULT 0,
    "passwordResetToken" TEXT,
    "passwordResetExpires" TIMESTAMP(3),
    "twoFactorEnabled" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "departments" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "departmentType" TEXT NOT NULL DEFAULT 'Clinical',
    "departmentHead" JSONB,
    "status" TEXT NOT NULL DEFAULT 'Active',
    "location" TEXT NOT NULL DEFAULT '',
    "contactNumber" TEXT NOT NULL DEFAULT '',
    "campus" TEXT NOT NULL DEFAULT '',
    "collegeInstitute" TEXT NOT NULL DEFAULT '',
    "buildingName" TEXT NOT NULL DEFAULT '',
    "officeRoomNumber" TEXT NOT NULL DEFAULT '',
    "usesQueue" BOOLEAN NOT NULL DEFAULT false,
    "entryPoint" BOOLEAN NOT NULL DEFAULT false,
    "nextUnits" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "reportsTo" TEXT NOT NULL DEFAULT '',
    "icon" TEXT NOT NULL DEFAULT 'fa-building',
    "colorBg" TEXT NOT NULL DEFAULT 'bg-blue-500',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "userName" TEXT NOT NULL,
    "userRole" TEXT NOT NULL DEFAULT 'Unknown',
    "action" TEXT NOT NULL,
    "result" TEXT NOT NULL DEFAULT 'success',
    "details" TEXT,
    "ipAddress" TEXT,
    "entityType" TEXT,
    "entityId" TEXT,
    "changes" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "queues" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "patientName" TEXT NOT NULL DEFAULT '',
    "visitId" TEXT,
    "queueNumber" TEXT,
    "clinicDate" TEXT,
    "visitType" TEXT NOT NULL DEFAULT '',
    "priority" "VisitPriority" NOT NULL DEFAULT 'Normal',
    "cancellationReason" TEXT NOT NULL DEFAULT '',
    "cancelledBy" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "createdBy" TEXT,
    "department" TEXT NOT NULL,
    "status" "QueueStatus" NOT NULL DEFAULT 'waiting',
    "labReturn" BOOLEAN NOT NULL DEFAULT false,
    "arrivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "calledAt" TIMESTAMP(3),
    "inProgressAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "isEmergency" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "queues_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "staffName" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "checkInTime" TIMESTAMP(3),
    "status" "AttendanceStatus" NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "attendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_corrections" (
    "id" TEXT NOT NULL,
    "attendanceId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "previousValues" JSONB NOT NULL,
    "proposedValues" JSONB NOT NULL,
    "attendanceUpdatedAt" TIMESTAMP(3) NOT NULL,
    "reason" VARCHAR(1000) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "requestedBy" TEXT NOT NULL,
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "attendance_corrections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_audit_logs" (
    "id" TEXT NOT NULL,
    "correctionId" TEXT NOT NULL,
    "attendanceId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "modifiedBy" TEXT NOT NULL,
    "modificationDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "previousValues" JSONB NOT NULL,
    "newValues" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "attendance_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "joinedDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'Active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "staff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rosters" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "shift" "RosterShift" NOT NULL,
    "isLocked" BOOLEAN NOT NULL DEFAULT false,
    "assignedBy" TEXT NOT NULL DEFAULT 'Clinic Head',
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rosters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_attendance" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "staffName" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "status" "StaffAttendanceStatus" NOT NULL,
    "lateArrival" BOOLEAN NOT NULL DEFAULT false,
    "shift" TEXT NOT NULL DEFAULT 'off',
    "checkInTime" TIMESTAMP(3),
    "checkOutTime" TIMESTAMP(3),
    "timeIn" TEXT,
    "timeOut" TEXT,
    "workingMinutes" INTEGER,
    "note" TEXT,
    "replacementStaffId" TEXT,
    "replacementShift" TEXT,
    "recordedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "staff_attendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patients" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "cardNumber" TEXT NOT NULL,
    "fullName" VARCHAR(200) NOT NULL,
    "firstName" VARCHAR(60) NOT NULL DEFAULT '',
    "fatherName" VARCHAR(60) NOT NULL DEFAULT '',
    "grandfatherName" VARCHAR(60) NOT NULL DEFAULT '',
    "sex" TEXT NOT NULL DEFAULT '',
    "dateOfBirth" TIMESTAMP(3),
    "age" INTEGER,
    "patientType" "PatientType" NOT NULL DEFAULT 'New Patient',
    "governmentIdNumber" VARCHAR(80),
    "universityIdNumber" VARCHAR(80),
    "allergies" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "chronicConditions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "phoneNumber" VARCHAR(30) NOT NULL DEFAULT '',
    "patientCategory" "PatientCategory" NOT NULL,
    "campus" VARCHAR(120) NOT NULL DEFAULT '',
    "academicDepartment" VARCHAR(120) NOT NULL DEFAULT '',
    "region" VARCHAR(100) NOT NULL DEFAULT '',
    "town" VARCHAR(100) NOT NULL DEFAULT '',
    "woreda" VARCHAR(100) NOT NULL DEFAULT '',
    "kebele" VARCHAR(100) NOT NULL DEFAULT '',
    "dormBlock" VARCHAR(80) NOT NULL DEFAULT '',
    "houseNumber" VARCHAR(40) NOT NULL DEFAULT '',
    "address" VARCHAR(500) NOT NULL DEFAULT '',
    "emergencyContactName" VARCHAR(120) NOT NULL DEFAULT '',
    "emergencyContactPhone" VARCHAR(30) NOT NULL DEFAULT '',
    "createdBy" TEXT,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "patients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clinic_visits" (
    "id" TEXT NOT NULL,
    "visitId" TEXT,
    "patientRecordId" TEXT,
    "patientId" TEXT NOT NULL,
    "patientName" TEXT NOT NULL,
    "visitDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "department" TEXT NOT NULL DEFAULT '',
    "visitType" "VisitType" NOT NULL DEFAULT 'New Visit',
    "priority" "VisitPriority" NOT NULL DEFAULT 'Normal',
    "status" "VisitStatus" NOT NULL DEFAULT 'Registered',
    "idempotencyKey" TEXT,
    "registeredBy" TEXT,
    "diagnosis" TEXT NOT NULL DEFAULT '',
    "examination" JSONB,
    "emergencyCare" JSONB,
    "waitTimeMinutes" INTEGER,
    "attendedByStaffId" TEXT,
    "emergency" BOOLEAN NOT NULL DEFAULT false,
    "emergencyResolved" BOOLEAN NOT NULL DEFAULT false,
    "referred" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clinic_visits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consultations" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "doctor" TEXT NOT NULL,
    "queueEntry" TEXT,
    "vitals" JSONB,
    "chiefComplaint" TEXT,
    "hpi" TEXT,
    "examination" TEXT,
    "diagnosis" JSONB NOT NULL,
    "disposition" TEXT NOT NULL DEFAULT 'Discharge',
    "followUpDate" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'in-progress',
    "completedAt" TIMESTAMP(3),
    "procedureOrders" JSONB,
    "referrals" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "consultations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_requests" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "mrn" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "patientName" TEXT NOT NULL,
    "age" INTEGER,
    "gender" TEXT,
    "requestBy" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tests" JSONB,
    "status" TEXT NOT NULL DEFAULT 'Pending',
    "results" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lab_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prescription_dispensing" (
    "id" TEXT NOT NULL,
    "consultationId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "mrn" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "patientName" TEXT NOT NULL,
    "prescribedBy" TEXT NOT NULL,
    "allergyWarning" TEXT NOT NULL DEFAULT '',
    "medicines" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Pending',
    "dispensedBy" TEXT,
    "dispensedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "prescription_dispensing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "referral_logs" (
    "id" TEXT NOT NULL,
    "examinationVisitId" TEXT,
    "serialNo" INTEGER NOT NULL,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "patientCardNumber" TEXT NOT NULL,
    "diseaseHmisClassification" TEXT NOT NULL,
    "patientCondition" TEXT NOT NULL DEFAULT 'Non emergency',
    "referredByHealthProfession" TEXT NOT NULL,
    "referredOrAmbulanceDriver" TEXT NOT NULL DEFAULT '',
    "time" TEXT NOT NULL DEFAULT '',
    "remark" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "referral_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_records" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "patientName" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "doctorName" TEXT NOT NULL,
    "diagnosis" TEXT NOT NULL,
    "isEmergency" BOOLEAN NOT NULL DEFAULT false,
    "waitTimeMinutes" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "patient_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "opd_records" (
    "id" TEXT NOT NULL,
    "identification" TEXT NOT NULL,
    "mrn" TEXT NOT NULL,
    "patientName" TEXT,
    "diagnosis" TEXT NOT NULL,
    "screening" TEXT NOT NULL DEFAULT 'No',
    "serviceDate" TEXT NOT NULL,
    "ncodDiagnosis" TEXT NOT NULL DEFAULT 'No',
    "hivTbStatus" TEXT,
    "visitType" TEXT NOT NULL DEFAULT 'New',
    "testResults" TEXT,
    "age" INTEGER NOT NULL,
    "sex" TEXT NOT NULL,
    "roadTrafficAccident" TEXT NOT NULL DEFAULT 'No',
    "referral" TEXT NOT NULL DEFAULT 'No',
    "address" TEXT,
    "doctorName" TEXT,
    "doctorSignature" TEXT,
    "date" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "opd_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "examination_patient_queues" (
    "id" TEXT NOT NULL,
    "queueNum" TEXT NOT NULL,
    "mrn" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "age" INTEGER NOT NULL,
    "gender" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Waiting',
    "waitTime" TEXT,
    "source" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "examination_patient_queues_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "examination_dashboard" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Waiting',
    "waitMinutes" INTEGER NOT NULL DEFAULT 0,
    "priority" TEXT NOT NULL DEFAULT 'Normal',
    "visitType" TEXT NOT NULL DEFAULT 'New',
    "vitals" JSONB,
    "diagnosis" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "examination_dashboard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "card_room_transfer_examinations" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "mrn" TEXT NOT NULL,
    "patientName" TEXT NOT NULL,
    "sourceRoom" TEXT NOT NULL DEFAULT 'EXAMINATION_ROOM',
    "destinationRoom" TEXT NOT NULL DEFAULT 'CARD_ROOM',
    "documents" JSONB,
    "snapshot" JSONB,
    "remarks" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'SENT_TO_CARD_ROOM',
    "sentBy" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "receivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "card_room_transfer_examinations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "examination_card_room_transfers" (
    "id" TEXT NOT NULL,
    "patientRecordId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "mrn" TEXT NOT NULL,
    "patientName" TEXT NOT NULL,
    "visitId" TEXT,
    "sourceRoom" TEXT NOT NULL DEFAULT '',
    "destinationRoom" TEXT NOT NULL DEFAULT '',
    "documents" JSONB,
    "snapshot" JSONB,
    "remarks" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'SENT_TO_CARD_ROOM',
    "sentBy" TEXT,
    "sentByName" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "receivedBy" TEXT,
    "receivedByName" TEXT,
    "receivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "examination_card_room_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clinic_approvals" (
    "id" TEXT NOT NULL,
    "requestType" TEXT NOT NULL,
    "requestNumber" TEXT NOT NULL DEFAULT '',
    "requesterUser" TEXT,
    "applicantName" TEXT NOT NULL,
    "applicantId" TEXT NOT NULL,
    "applicantRole" TEXT NOT NULL,
    "department" TEXT NOT NULL DEFAULT '',
    "requestedByDoctor" TEXT NOT NULL DEFAULT '',
    "reason" TEXT NOT NULL,
    "duration" TEXT NOT NULL DEFAULT '',
    "targetHospital" TEXT NOT NULL DEFAULT '',
    "attachmentUrl" TEXT NOT NULL DEFAULT '',
    "priority" TEXT NOT NULL DEFAULT 'normal',
    "leave" JSONB,
    "purchase" JSONB,
    "referral" JSONB,
    "certificate" JSONB,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "fulfillmentStatus" TEXT NOT NULL DEFAULT 'awaiting_approval',
    "rejectionReason" TEXT NOT NULL DEFAULT '',
    "approvedBy" TEXT NOT NULL DEFAULT '',
    "approvedAt" TIMESTAMP(3),
    "receivedBy" TEXT NOT NULL DEFAULT '',
    "receivedAt" TIMESTAMP(3),
    "decisionHistory" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clinic_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "medical_certificates" (
    "id" TEXT NOT NULL,
    "studentName" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "doctorName" TEXT NOT NULL,
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'pending',
    "requestDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewHistory" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "medical_certificates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clinic_department_reports" (
    "id" TEXT NOT NULL,
    "reportType" TEXT NOT NULL DEFAULT 'Department Report',
    "periodType" TEXT NOT NULL DEFAULT 'daily',
    "reportDate" TIMESTAMP(3),
    "periodStart" TIMESTAMP(3),
    "periodEnd" TIMESTAMP(3),
    "department" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT,
    "patientsServed" INTEGER,
    "completedServices" INTEGER,
    "staffPresent" INTEGER,
    "staffAbsent" INTEGER,
    "pendingCases" INTEGER,
    "problemsIncidents" TEXT,
    "medicineSupplyStatus" TEXT,
    "additionalNotes" TEXT,
    "reportFilters" JSONB,
    "reportSummary" JSONB,
    "reportRecords" JSONB,
    "deliveryStatus" TEXT NOT NULL DEFAULT '',
    "submittedBy" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewHistory" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clinic_department_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clinic_head_reports" (
    "id" TEXT NOT NULL,
    "reportType" TEXT NOT NULL,
    "title" VARCHAR(180) NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "generatedBy" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "reviewHistory" JSONB,
    "actionPlans" JSONB,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clinic_head_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clinic_notifications" (
    "id" TEXT NOT NULL,
    "recipient" TEXT,
    "request" TEXT,
    "departmentReport" TEXT,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "notificationType" TEXT NOT NULL DEFAULT 'clinic_workflow',
    "channel" TEXT NOT NULL DEFAULT 'in_app',
    "priority" TEXT NOT NULL DEFAULT 'normal',
    "deliveryStatus" TEXT NOT NULL DEFAULT 'created',
    "recipientRole" TEXT NOT NULL DEFAULT '',
    "recipientDepartment" TEXT NOT NULL DEFAULT '',
    "targetPath" TEXT NOT NULL DEFAULT '',
    "sender" TEXT,
    "batchId" TEXT,
    "deliveryAttempts" JSONB,
    "readAt" TIMESTAMP(3),
    "dismissedAt" TIMESTAMP(3),
    "dismissedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clinic_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clinic_operational_settings" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL DEFAULT 'clinic',
    "clinicProfile" JSONB,
    "workingHours" JSONB,
    "officialMarks" JSONB,
    "rosterRules" JSONB,
    "inventoryRules" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clinic_operational_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_settings" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL DEFAULT 'system',
    "general" JSONB,
    "security" JSONB,
    "notificationSettings" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "system_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "master_data_records" (
    "id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "departmentId" TEXT,
    "departmentName" TEXT NOT NULL DEFAULT '',
    "location" TEXT NOT NULL DEFAULT '',
    "durationMinutes" INTEGER,
    "strength" TEXT NOT NULL DEFAULT '',
    "dosageForm" TEXT NOT NULL DEFAULT '',
    "unit" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'Active',
    "isSeeded" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "master_data_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "id" TEXT NOT NULL,
    "roleName" TEXT NOT NULL,
    "roleCode" TEXT,
    "displayName" TEXT NOT NULL,
    "displayNameKey" TEXT,
    "description" TEXT NOT NULL DEFAULT '',
    "department" TEXT NOT NULL DEFAULT '',
    "departmentId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'Active',
    "isClearanceOffice" BOOLEAN NOT NULL DEFAULT false,
    "responsibilities" TEXT NOT NULL DEFAULT '',
    "reports" TEXT NOT NULL DEFAULT '',
    "isLocked" BOOLEAN NOT NULL DEFAULT false,
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_announcements" (
    "id" TEXT NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "message" VARCHAR(10000) NOT NULL,
    "audienceType" TEXT NOT NULL,
    "targetRole" TEXT,
    "targetDepartment" TEXT,
    "priority" TEXT NOT NULL DEFAULT 'normal',
    "status" TEXT NOT NULL DEFAULT 'sent',
    "createdBy" TEXT NOT NULL,
    "recipients" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "staff_announcements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shifts" (
    "id" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "shiftName" TEXT NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "breakDuration" INTEGER NOT NULL,
    "gracePeriod" INTEGER NOT NULL,
    "workingDays" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'Active',
    "createdBy" TEXT NOT NULL,
    "updatedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shifts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shift_assignments" (
    "id" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "staff" TEXT NOT NULL,
    "staffModel" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "departmentName" TEXT NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3),
    "workingDays" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "assignmentType" "ShiftAssignmentType" NOT NULL DEFAULT 'Regular',
    "notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "status" "ShiftAssignmentStatus" NOT NULL DEFAULT 'Active',
    "assignedBy" TEXT NOT NULL,
    "updatedBy" TEXT NOT NULL,
    "history" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shift_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "department_reports" (
    "id" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "reportType" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "submittedBy" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Draft',
    "patientsServed" INTEGER,
    "staffPresent" INTEGER,
    "criticalNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "department_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dispensary_inventory" (
    "id" TEXT NOT NULL,
    "itemCode" TEXT NOT NULL,
    "itemDescription" TEXT NOT NULL,
    "uom" TEXT NOT NULL,
    "subInventory" TEXT NOT NULL DEFAULT 'Clinical S',
    "itemCategory" TEXT NOT NULL,
    "batchNo" TEXT NOT NULL,
    "serialNo" TEXT NOT NULL DEFAULT '-',
    "quantity" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "unitPrice" DOUBLE PRECISION NOT NULL,
    "totalAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "expiryDate" TIMESTAMP(3) NOT NULL,
    "model19Number" TEXT,
    "model22Number" TEXT,
    "source" TEXT,
    "status" TEXT NOT NULL DEFAULT 'Available',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dispensary_inventory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dispensary_inventory_transactions" (
    "id" TEXT NOT NULL,
    "modelNumber" TEXT NOT NULL,
    "modelType" TEXT NOT NULL,
    "transactionType" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT '',
    "destination" TEXT NOT NULL DEFAULT '',
    "poNumber" TEXT NOT NULL DEFAULT '',
    "buyer" TEXT NOT NULL DEFAULT '',
    "performedBy" TEXT NOT NULL DEFAULT '',
    "transactionDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "items" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dispensary_inventory_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clinic_inventory" (
    "id" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "itemCode" TEXT NOT NULL DEFAULT '',
    "masterDataId" TEXT,
    "category" TEXT NOT NULL DEFAULT 'Other',
    "storageLocation" TEXT NOT NULL DEFAULT '',
    "quantity" DOUBLE PRECISION NOT NULL,
    "reorderLevel" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "unit" TEXT NOT NULL DEFAULT 'units',
    "expiryDate" TIMESTAMP(3),
    "batches" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clinic_inventory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clinic_dispensing_logs" (
    "id" TEXT NOT NULL,
    "medicineId" TEXT,
    "medicineName" TEXT NOT NULL,
    "quantityDispensed" DOUBLE PRECISION NOT NULL,
    "batchNumber" TEXT,
    "expiryDate" TIMESTAMP(3),
    "department" TEXT,
    "dispensedToPatientId" TEXT,
    "dispensedByDoctorOrPharmacist" TEXT,
    "dispensedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clinic_dispensing_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "medicines" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "minReorderLevel" INTEGER NOT NULL DEFAULT 10,
    "expiryDate" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'in_stock',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "medicines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dispensing_logs" (
    "id" TEXT NOT NULL,
    "medicineId" TEXT NOT NULL,
    "medicineName" TEXT NOT NULL,
    "quantityDispensed" INTEGER NOT NULL,
    "dispensedToPatientId" TEXT NOT NULL,
    "dispensedByDoctorOrPharmacist" TEXT NOT NULL,
    "dispensedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dispensing_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "requests_and_procurement" (
    "id" TEXT NOT NULL,
    "department" TEXT NOT NULL DEFAULT 'Card Room',
    "requesterName" TEXT NOT NULL,
    "requestType" TEXT NOT NULL,
    "category" TEXT,
    "itemName" TEXT,
    "quantity" DOUBLE PRECISION,
    "urgency" TEXT,
    "leaveType" TEXT,
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "reason" TEXT,
    "status" TEXT NOT NULL DEFAULT 'Pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "requests_and_procurement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_requisitions" (
    "id" TEXT NOT NULL,
    "requisitionNo" TEXT NOT NULL,
    "requestedBy" TEXT NOT NULL,
    "department" TEXT NOT NULL DEFAULT 'Dispensary / Pharmacy',
    "reason" TEXT NOT NULL,
    "items" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Pending Approval',
    "model22Reference" TEXT NOT NULL DEFAULT '',
    "model22Issues" JSONB,
    "approvedBy" TEXT NOT NULL DEFAULT '',
    "approvedAt" TIMESTAMP(3),
    "issuedAt" TIMESTAMP(3),
    "receivedBy" TEXT NOT NULL DEFAULT '',
    "receivedAt" TIMESTAMP(3),
    "approvalRemark" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "store_requisitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "queuecounters" (
    "_id" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "queuecounters_pkey" PRIMARY KEY ("_id")
);

-- CreateTable
CREATE TABLE "_ConsultationLabRequests" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_ConsultationLabRequests_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_usernameNormalized_key" ON "users"("usernameNormalized");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_username_idx" ON "users"("username");

-- CreateIndex
CREATE INDEX "users_createdAt_id_idx" ON "users"("createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "departments_code_key" ON "departments"("code");

-- CreateIndex
CREATE INDEX "audit_logs_entityType_entityId_createdAt_idx" ON "audit_logs"("entityType", "entityId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_createdAt_action_idx" ON "audit_logs"("createdAt", "action");

-- CreateIndex
CREATE INDEX "audit_logs_userId_createdAt_idx" ON "audit_logs"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "queues_clinicDate_department_status_priority_idx" ON "queues"("clinicDate", "department", "status", "priority");

-- CreateIndex
CREATE UNIQUE INDEX "queues_queueNumber_clinicDate_key" ON "queues"("queueNumber", "clinicDate");

-- CreateIndex
CREATE INDEX "attendance_corrections_attendanceId_idx" ON "attendance_corrections"("attendanceId");

-- CreateIndex
CREATE INDEX "attendance_corrections_staffId_idx" ON "attendance_corrections"("staffId");

-- CreateIndex
CREATE INDEX "attendance_corrections_date_idx" ON "attendance_corrections"("date");

-- CreateIndex
CREATE INDEX "attendance_corrections_status_createdAt_idx" ON "attendance_corrections"("status", "createdAt");

-- CreateIndex
CREATE INDEX "attendance_audit_logs_correctionId_idx" ON "attendance_audit_logs"("correctionId");

-- CreateIndex
CREATE INDEX "attendance_audit_logs_staffId_date_idx" ON "attendance_audit_logs"("staffId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "staff_email_key" ON "staff"("email");

-- CreateIndex
CREATE UNIQUE INDEX "rosters_staffId_date_key" ON "rosters"("staffId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "staff_attendance_staffId_date_key" ON "staff_attendance"("staffId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "patients_patientId_key" ON "patients"("patientId");

-- CreateIndex
CREATE UNIQUE INDEX "patients_cardNumber_key" ON "patients"("cardNumber");

-- CreateIndex
CREATE UNIQUE INDEX "patients_governmentIdNumber_key" ON "patients"("governmentIdNumber");

-- CreateIndex
CREATE UNIQUE INDEX "patients_universityIdNumber_key" ON "patients"("universityIdNumber");

-- CreateIndex
CREATE INDEX "patients_fullName_idx" ON "patients"("fullName");

-- CreateIndex
CREATE INDEX "patients_createdAt_idx" ON "patients"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "clinic_visits_visitId_key" ON "clinic_visits"("visitId");

-- CreateIndex
CREATE UNIQUE INDEX "clinic_visits_idempotencyKey_key" ON "clinic_visits"("idempotencyKey");

-- CreateIndex
CREATE INDEX "clinic_visits_patientRecordId_idx" ON "clinic_visits"("patientRecordId");

-- CreateIndex
CREATE INDEX "clinic_visits_attendedByStaffId_idx" ON "clinic_visits"("attendedByStaffId");

-- CreateIndex
CREATE INDEX "clinic_visits_visitDate_emergency_department_idx" ON "clinic_visits"("visitDate", "emergency", "department");

-- CreateIndex
CREATE INDEX "lab_requests_patientId_idx" ON "lab_requests"("patientId");

-- CreateIndex
CREATE INDEX "lab_requests_status_date_idx" ON "lab_requests"("status", "date");

-- CreateIndex
CREATE INDEX "prescription_dispensing_patientId_idx" ON "prescription_dispensing"("patientId");

-- CreateIndex
CREATE INDEX "prescription_dispensing_consultationId_idx" ON "prescription_dispensing"("consultationId");

-- CreateIndex
CREATE INDEX "referral_logs_examinationVisitId_idx" ON "referral_logs"("examinationVisitId");

-- CreateIndex
CREATE INDEX "patient_records_patientId_idx" ON "patient_records"("patientId");

-- CreateIndex
CREATE INDEX "opd_records_mrn_idx" ON "opd_records"("mrn");

-- CreateIndex
CREATE UNIQUE INDEX "examination_patient_queues_mrn_key" ON "examination_patient_queues"("mrn");

-- CreateIndex
CREATE INDEX "examination_patient_queues_status_createdAt_idx" ON "examination_patient_queues"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "examination_dashboard_studentId_key" ON "examination_dashboard"("studentId");

-- CreateIndex
CREATE INDEX "examination_dashboard_status_priority_idx" ON "examination_dashboard"("status", "priority");

-- CreateIndex
CREATE INDEX "card_room_transfer_examinations_patientId_status_idx" ON "card_room_transfer_examinations"("patientId", "status");

-- CreateIndex
CREATE INDEX "examination_card_room_transfers_patientRecordId_status_idx" ON "examination_card_room_transfers"("patientRecordId", "status");

-- CreateIndex
CREATE INDEX "examination_card_room_transfers_status_sentAt_idx" ON "examination_card_room_transfers"("status", "sentAt");

-- CreateIndex
CREATE INDEX "clinic_approvals_requestType_status_createdAt_idx" ON "clinic_approvals"("requestType", "status", "createdAt");

-- CreateIndex
CREATE INDEX "clinic_approvals_department_createdAt_idx" ON "clinic_approvals"("department", "createdAt");

-- CreateIndex
CREATE INDEX "clinic_department_reports_department_submittedAt_idx" ON "clinic_department_reports"("department", "submittedAt");

-- CreateIndex
CREATE INDEX "clinic_department_reports_submittedBy_status_submittedAt_idx" ON "clinic_department_reports"("submittedBy", "status", "submittedAt");

-- CreateIndex
CREATE INDEX "clinic_head_reports_reportType_idx" ON "clinic_head_reports"("reportType");

-- CreateIndex
CREATE INDEX "clinic_head_reports_periodStart_idx" ON "clinic_head_reports"("periodStart");

-- CreateIndex
CREATE INDEX "clinic_head_reports_status_periodStart_idx" ON "clinic_head_reports"("status", "periodStart");

-- CreateIndex
CREATE INDEX "clinic_notifications_recipient_createdAt_idx" ON "clinic_notifications"("recipient", "createdAt");

-- CreateIndex
CREATE INDEX "clinic_notifications_notificationType_idx" ON "clinic_notifications"("notificationType");

-- CreateIndex
CREATE INDEX "clinic_notifications_channel_idx" ON "clinic_notifications"("channel");

-- CreateIndex
CREATE INDEX "clinic_notifications_priority_idx" ON "clinic_notifications"("priority");

-- CreateIndex
CREATE INDEX "clinic_notifications_deliveryStatus_idx" ON "clinic_notifications"("deliveryStatus");

-- CreateIndex
CREATE INDEX "clinic_notifications_dismissedAt_idx" ON "clinic_notifications"("dismissedAt");

-- CreateIndex
CREATE UNIQUE INDEX "clinic_notifications_batchId_recipient_key" ON "clinic_notifications"("batchId", "recipient");

-- CreateIndex
CREATE UNIQUE INDEX "clinic_operational_settings_key_key" ON "clinic_operational_settings"("key");

-- CreateIndex
CREATE UNIQUE INDEX "system_settings_key_key" ON "system_settings"("key");

-- CreateIndex
CREATE INDEX "master_data_records_category_idx" ON "master_data_records"("category");

-- CreateIndex
CREATE INDEX "master_data_records_status_idx" ON "master_data_records"("status");

-- CreateIndex
CREATE UNIQUE INDEX "master_data_records_category_code_key" ON "master_data_records"("category", "code");

-- CreateIndex
CREATE UNIQUE INDEX "master_data_records_category_nameKey_key" ON "master_data_records"("category", "nameKey");

-- CreateIndex
CREATE UNIQUE INDEX "role_permissions_roleName_key" ON "role_permissions"("roleName");

-- CreateIndex
CREATE UNIQUE INDEX "role_permissions_roleCode_key" ON "role_permissions"("roleCode");

-- CreateIndex
CREATE UNIQUE INDEX "role_permissions_displayNameKey_key" ON "role_permissions"("displayNameKey");

-- CreateIndex
CREATE INDEX "staff_announcements_status_createdAt_idx" ON "staff_announcements"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "shifts_shiftId_key" ON "shifts"("shiftId");

-- CreateIndex
CREATE INDEX "shifts_shiftName_idx" ON "shifts"("shiftName");

-- CreateIndex
CREATE INDEX "shifts_status_createdAt_idx" ON "shifts"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "shift_assignments_assignmentId_key" ON "shift_assignments"("assignmentId");

-- CreateIndex
CREATE INDEX "shift_assignments_shiftId_status_idx" ON "shift_assignments"("shiftId", "status");

-- CreateIndex
CREATE INDEX "shift_assignments_staff_status_startDate_endDate_idx" ON "shift_assignments"("staff", "status", "startDate", "endDate");

-- CreateIndex
CREATE INDEX "shift_assignments_departmentId_status_idx" ON "shift_assignments"("departmentId", "status");

-- CreateIndex
CREATE INDEX "department_reports_department_date_idx" ON "department_reports"("department", "date");

-- CreateIndex
CREATE UNIQUE INDEX "dispensary_inventory_itemCode_key" ON "dispensary_inventory"("itemCode");

-- CreateIndex
CREATE INDEX "dispensary_inventory_status_expiryDate_idx" ON "dispensary_inventory"("status", "expiryDate");

-- CreateIndex
CREATE INDEX "dispensary_inventory_transactions_modelNumber_modelType_idx" ON "dispensary_inventory_transactions"("modelNumber", "modelType");

-- CreateIndex
CREATE INDEX "dispensary_inventory_transactions_transactionDate_idx" ON "dispensary_inventory_transactions"("transactionDate");

-- CreateIndex
CREATE INDEX "clinic_inventory_masterDataId_idx" ON "clinic_inventory"("masterDataId");

-- CreateIndex
CREATE INDEX "clinic_inventory_quantity_reorderLevel_idx" ON "clinic_inventory"("quantity", "reorderLevel");

-- CreateIndex
CREATE INDEX "medicines_status_expiryDate_idx" ON "medicines"("status", "expiryDate");

-- CreateIndex
CREATE INDEX "dispensing_logs_medicineId_dispensedAt_idx" ON "dispensing_logs"("medicineId", "dispensedAt");

-- CreateIndex
CREATE INDEX "requests_and_procurement_department_status_createdAt_idx" ON "requests_and_procurement"("department", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "store_requisitions_requisitionNo_key" ON "store_requisitions"("requisitionNo");

-- CreateIndex
CREATE INDEX "store_requisitions_status_createdAt_idx" ON "store_requisitions"("status", "createdAt");

-- CreateIndex
CREATE INDEX "_ConsultationLabRequests_B_index" ON "_ConsultationLabRequests"("B");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "queues" ADD CONSTRAINT "queues_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "clinic_visits"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "queues" ADD CONSTRAINT "queues_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "queues" ADD CONSTRAINT "queues_cancelledBy_fkey" FOREIGN KEY ("cancelledBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_corrections" ADD CONSTRAINT "attendance_corrections_attendanceId_fkey" FOREIGN KEY ("attendanceId") REFERENCES "staff_attendance"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_corrections" ADD CONSTRAINT "attendance_corrections_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_corrections" ADD CONSTRAINT "attendance_corrections_requestedBy_fkey" FOREIGN KEY ("requestedBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_corrections" ADD CONSTRAINT "attendance_corrections_reviewedBy_fkey" FOREIGN KEY ("reviewedBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_audit_logs" ADD CONSTRAINT "attendance_audit_logs_correctionId_fkey" FOREIGN KEY ("correctionId") REFERENCES "attendance_corrections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_audit_logs" ADD CONSTRAINT "attendance_audit_logs_attendanceId_fkey" FOREIGN KEY ("attendanceId") REFERENCES "staff_attendance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_audit_logs" ADD CONSTRAINT "attendance_audit_logs_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_audit_logs" ADD CONSTRAINT "attendance_audit_logs_modifiedBy_fkey" FOREIGN KEY ("modifiedBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rosters" ADD CONSTRAINT "rosters_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_attendance" ADD CONSTRAINT "staff_attendance_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_attendance" ADD CONSTRAINT "staff_attendance_replacementStaffId_fkey" FOREIGN KEY ("replacementStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_attendance" ADD CONSTRAINT "staff_attendance_recordedBy_fkey" FOREIGN KEY ("recordedBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patients" ADD CONSTRAINT "patients_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patients" ADD CONSTRAINT "patients_updatedBy_fkey" FOREIGN KEY ("updatedBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinic_visits" ADD CONSTRAINT "clinic_visits_patientRecordId_fkey" FOREIGN KEY ("patientRecordId") REFERENCES "patients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinic_visits" ADD CONSTRAINT "clinic_visits_registeredBy_fkey" FOREIGN KEY ("registeredBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinic_visits" ADD CONSTRAINT "clinic_visits_attendedByStaffId_fkey" FOREIGN KEY ("attendedByStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consultations" ADD CONSTRAINT "consultations_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consultations" ADD CONSTRAINT "consultations_doctor_fkey" FOREIGN KEY ("doctor") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_requests" ADD CONSTRAINT "lab_requests_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prescription_dispensing" ADD CONSTRAINT "prescription_dispensing_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "consultations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prescription_dispensing" ADD CONSTRAINT "prescription_dispensing_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referral_logs" ADD CONSTRAINT "referral_logs_examinationVisitId_fkey" FOREIGN KEY ("examinationVisitId") REFERENCES "clinic_visits"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "card_room_transfer_examinations" ADD CONSTRAINT "card_room_transfer_examinations_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "card_room_transfer_examinations" ADD CONSTRAINT "card_room_transfer_examinations_sentBy_fkey" FOREIGN KEY ("sentBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "examination_card_room_transfers" ADD CONSTRAINT "examination_card_room_transfers_patientRecordId_fkey" FOREIGN KEY ("patientRecordId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "examination_card_room_transfers" ADD CONSTRAINT "examination_card_room_transfers_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "clinic_visits"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "examination_card_room_transfers" ADD CONSTRAINT "examination_card_room_transfers_sentBy_fkey" FOREIGN KEY ("sentBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "examination_card_room_transfers" ADD CONSTRAINT "examination_card_room_transfers_receivedBy_fkey" FOREIGN KEY ("receivedBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinic_approvals" ADD CONSTRAINT "clinic_approvals_requesterUser_fkey" FOREIGN KEY ("requesterUser") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinic_department_reports" ADD CONSTRAINT "clinic_department_reports_submittedBy_fkey" FOREIGN KEY ("submittedBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinic_department_reports" ADD CONSTRAINT "clinic_department_reports_reviewedBy_fkey" FOREIGN KEY ("reviewedBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinic_head_reports" ADD CONSTRAINT "clinic_head_reports_generatedBy_fkey" FOREIGN KEY ("generatedBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinic_head_reports" ADD CONSTRAINT "clinic_head_reports_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinic_notifications" ADD CONSTRAINT "clinic_notifications_recipient_fkey" FOREIGN KEY ("recipient") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinic_notifications" ADD CONSTRAINT "clinic_notifications_request_fkey" FOREIGN KEY ("request") REFERENCES "clinic_approvals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinic_notifications" ADD CONSTRAINT "clinic_notifications_departmentReport_fkey" FOREIGN KEY ("departmentReport") REFERENCES "clinic_department_reports"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinic_notifications" ADD CONSTRAINT "clinic_notifications_sender_fkey" FOREIGN KEY ("sender") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinic_notifications" ADD CONSTRAINT "clinic_notifications_dismissedBy_fkey" FOREIGN KEY ("dismissedBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "master_data_records" ADD CONSTRAINT "master_data_records_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_announcements" ADD CONSTRAINT "staff_announcements_targetDepartment_fkey" FOREIGN KEY ("targetDepartment") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_announcements" ADD CONSTRAINT "staff_announcements_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_updatedBy_fkey" FOREIGN KEY ("updatedBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_assignments" ADD CONSTRAINT "shift_assignments_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "shifts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_assignments" ADD CONSTRAINT "shift_assignments_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_assignments" ADD CONSTRAINT "shift_assignments_assignedBy_fkey" FOREIGN KEY ("assignedBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_assignments" ADD CONSTRAINT "shift_assignments_updatedBy_fkey" FOREIGN KEY ("updatedBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinic_inventory" ADD CONSTRAINT "clinic_inventory_masterDataId_fkey" FOREIGN KEY ("masterDataId") REFERENCES "master_data_records"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispensing_logs" ADD CONSTRAINT "dispensing_logs_medicineId_fkey" FOREIGN KEY ("medicineId") REFERENCES "medicines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ConsultationLabRequests" ADD CONSTRAINT "_ConsultationLabRequests_A_fkey" FOREIGN KEY ("A") REFERENCES "consultations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ConsultationLabRequests" ADD CONSTRAINT "_ConsultationLabRequests_B_fkey" FOREIGN KEY ("B") REFERENCES "lab_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
