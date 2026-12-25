import "dotenv/config";
import bcrypt from "bcrypt";
import prisma from "../src/db/prisma.js";

const DEMO_EMAIL = "demo@example.com";
const DEMO_PASSWORD = "123456789";
const DEMO_HANDLE = "demo";

const main = async () => {
  const hashedPassword = await bcrypt.hash(DEMO_PASSWORD, 10);

  await prisma.user.upsert({
    where: { email: DEMO_EMAIL },
    update: {
      username: "Demo Account",
      handler: DEMO_HANDLE,
      password: hashedPassword,
      about: "Welcome to Odin Book — a place for ideas worth sharing.",
    },
    create: {
      email: DEMO_EMAIL,
      username: "Demo Account",
      handler: DEMO_HANDLE,
      password: hashedPassword,
      about: "Welcome to Odin Book — a place for ideas worth sharing.",
    },
  });

  console.log(`Demo user ready (${DEMO_EMAIL} / ${DEMO_PASSWORD})`);
};

main()
  .catch((error) => {
    console.error("Failed to ensure demo user", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
