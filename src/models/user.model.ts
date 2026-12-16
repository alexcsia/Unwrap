import prisma from "@/utils/prisma.util";
import { Prisma } from "@prisma/client";

export const findUserByEmail = async (email: string) => {
  return await prisma.user.findUnique({
    where: { email: email },
  });
};

export const findUserById = async (userId: string) => {
  return await prisma.user.findFirst({ where: { id: userId } });
};

export const createUser = async (
  email: string,
  displayName: string,
  passwordHash: string,
) => {
  const user = await prisma.user.create({
    data: {
      email,
      displayName,
      passwordHash,
    },
    select: {
      id: true,
      email: true,
      displayName: true,
      createdAt: true,
    },
  });

  return user;
};

export const updateUser = async (
  userId: string,
  username?: string,
  email?: string,
) => {
  const data: Prisma.UserUpdateInput = {};

  if (username !== undefined) {
    data.displayName = username;
  }

  if (email !== undefined) {
    data.email = email;
  }

  return prisma.user.update({
    where: { id: userId },
    data,
  });
};

export const changeUserPassword = async (
  newPassword: string,
  userId: string,
) => {
  await prisma.user.update({
    where: { id: userId },
    data: {
      passwordHash: newPassword,
    },
  });
};
