import { PrismaClient, type Prisma } from "@prisma/client";

/** Client normal ou transaction en cours: les écritures qui doivent réussir ensemble reçoivent la transaction. */
export type DbClient = Prisma.TransactionClient;

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const db = globalForPrisma.prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;
