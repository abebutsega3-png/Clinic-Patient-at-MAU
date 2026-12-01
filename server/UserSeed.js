
import { connectToDB, prisma } from "./db/db.js";
import bcrypt from "bcrypt";
import dotenv from "dotenv";
import { fileURLToPath } from "url";

// Load environment variables from server/.env
dotenv.config({
    path: fileURLToPath(new URL("./.env", import.meta.url))
});

const userRegister = async () => {
    try {
        // 1. Connect to PostgreSQL Database
        console.log("Connecting to PostgreSQL...");
        await connectToDB();

        console.log("Connected to PostgreSQL successfully!");

        // ==========================================
        // 2. Admin Account Configuration
        // ==========================================

        const adminEmail = (
            process.env.ADMIN_EMAIL || "admin@mau.edu.et"
        ).trim().toLowerCase();

        const adminPassword = process.env.ADMIN_PASSWORD || "admin123";

        const hashedAdminPassword = await bcrypt.hash(adminPassword, 12);

        const existingAdmin = await prisma.user.findUnique({
            where: {
                email: adminEmail
            }
        });

        if (existingAdmin) {
            if (existingAdmin.role !== "Admin") {
                throw new Error(
                    `The account ${adminEmail} already exists and is not an admin.`
                );
            }

            await prisma.user.update({
                where: {
                    id: existingAdmin.id
                },
                data: {
                    password: hashedAdminPassword
                }
            });

            console.log(`Admin account password updated: ${adminEmail}`);
        } else {
            await prisma.user.create({
                data: {
                    name: "System Admin",
                    email: adminEmail,
                    password: hashedAdminPassword,
                    role: "Admin",
                    roles: ["Admin"],
                    activeRole: "Admin",
                    status: "Active"
                }
            });

            console.log("Admin account created successfully!");
            console.log(`Email: ${adminEmail}`);
        }

        // ==========================================
        // 3. Clinic Head Account Configuration
        // ==========================================

        const clinicHeadUsername = (
            process.env.CLINIC_HEAD_USERNAME || "clinichead"
        ).trim();

        const clinicHeadEmail = (
            process.env.CLINIC_HEAD_EMAIL || "clinichead@mau.edu.et"
        ).trim().toLowerCase();

        const clinicHeadPassword =
            process.env.CLINIC_HEAD_PASSWORD || "head1234";

        const existingClinicHead = await prisma.user.findFirst({
            where: {
                OR: [
                    { email: clinicHeadEmail },
                    { username: clinicHeadUsername }
                ]
            }
        });

        if (existingClinicHead) {
            console.log(
                `Clinic Head account already exists: Username: ${clinicHeadUsername}`
            );
        } else {
            await prisma.user.create({
                data: {
                    name: "Clinic Head",
                    username: clinicHeadUsername,
                    email: clinicHeadEmail,
                    password: await bcrypt.hash(clinicHeadPassword, 10),
                    role: "Clinic Head",
                    roles: ["Clinic Head"],
                    activeRole: "Clinic Head",
                    status: "Active"
                }
            });

            console.log(
                `Clinic Head account created: Username: ${clinicHeadUsername}`
            );
        }

        // ==========================================
        // 4. Card Chief Account Configuration
        // ==========================================

        const cardChiefUsername = (
            process.env.CARD_CHIEF_USERNAME || "cardchief"
        ).trim();

        const cardChiefEmail = (
            process.env.CARD_CHIEF_EMAIL || "cardchief@mau.edu.et"
        ).trim().toLowerCase();

        const cardChiefPassword =
            process.env.CARD_CHIEF_PASSWORD || "card1234";

        const existingCardChief = await prisma.user.findFirst({
            where: {
                OR: [
                    { email: cardChiefEmail },
                    { username: cardChiefUsername }
                ]
            }
        });

        if (existingCardChief) {
            console.log(
                `Card Chief account already exists: Username: ${cardChiefUsername}`
            );
        } else {
            await prisma.user.create({
                data: {
                    name: "Card Chief",
                    username: cardChiefUsername,
                    email: cardChiefEmail,
                    password: await bcrypt.hash(cardChiefPassword, 10),
                    role: "Card Chief",
                    roles: ["Card Chief"],
                    activeRole: "Card Chief",
                    status: "Active"
                }
            });

            console.log(
                `Card Chief account created: Username: ${cardChiefUsername}`
            );
        }

        // ==========================================
        // 5. Success Summary
        // ==========================================

        console.log("\n==========================================");
        console.log("USER SEEDING COMPLETED SUCCESSFULLY");
        console.log("==========================================");
        console.log(`Admin Email: ${adminEmail}`);
        console.log(`Clinic Head Username: ${clinicHeadUsername}`);
        console.log(`Card Chief Username: ${cardChiefUsername}`);
        console.log("==========================================\n");

    } catch (error) {
        console.error("\nError seeding users:");
        console.error(error);

        process.exitCode = 1;

    } finally {
        await prisma.$disconnect();
        console.log("Database disconnected successfully.");
    }
};

userRegister();
