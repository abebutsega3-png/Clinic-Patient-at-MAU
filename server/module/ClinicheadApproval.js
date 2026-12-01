
import prisma from '../db/db.js';

const ClinicApproval = {
  create: async (data) => {
    return prisma.clinicApproval.create({
      data,
    });
  },

  find: async (filter = {}) => {
    return prisma.clinicApproval.findMany({
      where: filter,
      orderBy: { createdAt: "desc" },
    });
  },

  findById: async (id) => {
    return prisma.clinicApproval.findUnique({
      where: { id },
    });
  },

  findOne: async (filter) => {
    return prisma.clinicApproval.findFirst({
      where: filter,
    });
  },

  findByIdAndUpdate: async (id, data) => {
    return prisma.clinicApproval.update({
      where: { id },
      data,
    });
  },

  findByIdAndDelete: async (id) => {
    return prisma.clinicApproval.delete({
      where: { id },
    });
  },

  countDocuments: async (filter = {}) => {
    return prisma.clinicApproval.count({
      where: filter,
    });
  },
};

export default ClinicApproval;
