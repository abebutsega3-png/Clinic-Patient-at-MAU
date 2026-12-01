
import dotenv from "dotenv";
import { PrismaClient } from "../generated/prisma/client.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { fileURLToPath } from "url";

dotenv.config({
    path: fileURLToPath(new URL("../.env", import.meta.url)),
});

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
    throw new Error("DATABASE_URL is missing in server/.env");
}

const adapter = new PrismaPg({
    connectionString,
});

export const prisma = new PrismaClient({
    adapter,
});

export const disconnectFromDB = () => prisma.$disconnect();

export const connectToDB = async () => {
    try {
        await prisma.$connect();

        const result = await prisma.$queryRaw`
            SELECT current_database() AS database
        `;

        console.log("Connected to PostgreSQL successfully!");
        console.log(`Database "${result[0].database}" is ready.`);
    } catch (error) {
        console.error("PostgreSQL connection failed:", error.message);
        throw error;
    }
};

export default prisma;
