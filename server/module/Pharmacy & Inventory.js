import prisma from '../db/db.js';

export const Medicine = prisma.medicine;
export const DispensingLog = prisma.dispensingLog;

export default { Medicine, DispensingLog };
