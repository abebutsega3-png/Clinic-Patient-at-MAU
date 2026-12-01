import { prisma } from '../db/db.js';

const MedicalCertificate = prisma.medicalCertificate;

export const formatMedicalCertificate = (record) => (
  record ? { ...record, _id: record.id } : null
);

export const decidePendingMedicalCertificate = async ({ id, status, comment, actor }) => (
  prisma.$transaction(async (transaction) => {
    const current = await transaction.medicalCertificate.findFirst({
      where: { id, status: 'pending' },
      select: { reviewHistory: true },
    });

    if (!current) return null;

    const actorId = actor?.id ?? actor?._id;
    const reviewHistory = Array.isArray(current.reviewHistory) ? current.reviewHistory : [];
    const update = await transaction.medicalCertificate.updateMany({
      where: { id, status: 'pending' },
      data: {
        status,
        ...(status === 'approved'
          ? {
            approvedBy: actor?.name || 'Clinic Head',
            approvedAt: new Date(),
          }
          : {}),
        updatedAt: new Date(),
        reviewHistory: [
          ...reviewHistory,
          {
            action: status,
            previousStatus: 'pending',
            status,
            comment,
            actorId: actorId == null ? null : String(actorId),
            actorName: actor?.name || 'Clinic Head',
            actedAt: new Date().toISOString(),
          },
        ],
      },
    });

    if (update.count === 0) return null;

    return formatMedicalCertificate(
      await transaction.medicalCertificate.findUnique({ where: { id } })
    );
  })
);

export default MedicalCertificate;
