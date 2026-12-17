import prisma from "@/utils/prisma.util";
import { deleteQueue } from "@/lib/queue";

export const deleteUserService = async (userId: string) => {
  console.log("In service");
  await softDeleteUser(userId);
  await deleteConnectedPlatforms(userId);
  await deleteInternalAuthSessions(userId);
  await queueDeletionJob(userId);
};

export const queueDeletionJob = async (userId: string) => {
  console.log("Creating job");

  const createdJob = deleteQueue.add(
    "delete-user",
    { userId: userId },
    {
      removeOnComplete: true,
      removeOnFail: { count: 1000 },
      attempts: 3,
      backoff: { type: "exponential", delay: 2000 },
    },
  );
};

export const softDeleteUser = async (userId: string) => {
  await prisma.user.update({
    where: { id: userId },
    data: {
      email: `deleted_${userId}@deleted.invalid`,
      displayName: "Deleted user",
      passwordHash: "undefined",
    },
  });
};

export const deleteConnectedPlatforms = async (userId: string) => {
  await prisma.connectedPlatforms.deleteMany({
    where: { id: userId },
  });
};

export const deleteInternalAuthSessions = async (userId: string) => {
  await prisma.internalAuthSessions.deleteMany({
    where: { id: userId },
  });
};
