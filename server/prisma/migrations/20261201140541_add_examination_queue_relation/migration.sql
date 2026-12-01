-- AlterTable
ALTER TABLE "examination_patient_queues" ADD COLUMN     "type" TEXT DEFAULT 'Waiting',
ALTER COLUMN "waitTime" SET DEFAULT '0 min',
ALTER COLUMN "source" SET DEFAULT 'Card Room';

-- CreateIndex
CREATE INDEX "consultations_queueEntry_idx" ON "consultations"("queueEntry");

-- AddForeignKey
ALTER TABLE "consultations" ADD CONSTRAINT "consultations_queueEntry_fkey" FOREIGN KEY ("queueEntry") REFERENCES "examination_patient_queues"("id") ON DELETE SET NULL ON UPDATE CASCADE;
