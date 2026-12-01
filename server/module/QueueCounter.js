import { prisma } from '../db/db.js';

export const incrementQueueCounter = async (id) => {
  const counter = await prisma.queueCounter.upsert({
    where: { id },
    create: { id, sequence: 1 },
    update: { sequence: { increment: 1 } },
    select: { sequence: true },
  });
  return counter.sequence;
};

export default prisma.queueCounter;
