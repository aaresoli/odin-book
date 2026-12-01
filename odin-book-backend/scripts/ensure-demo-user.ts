import "dotenv/config";
import bcrypt from "bcrypt";
import prisma from "../src/db/prisma.js";

/**
 * Ensures the public demo account exists and is flagged `isDemo` (read-only for identity,
 * credentials and uploads — see middleware/demoGuard.ts). Idempotent and non-fatal: it is run
 * as a release command and must never block a deploy, so failures are logged and exit 0.
 */

const DEMO_EMAIL = "demo@example.com";
const DEMO_PASSWORD = "123456789";
const DEMO_HANDLE = "demo";
const DEMO_USERNAME = "Demo Account";
const DEMO_ABOUT = "Welcome to Odin Book. This is the demo account.";

const main = async () => {
  const existing = await prisma.user.findUnique({
    where: { email: DEMO_EMAIL },
    select: { id: true, password: true },
  });

  if (existing) {
    const passwordOk = await bcrypt.compare(DEMO_PASSWORD, existing.password);
    await prisma.user.update({
      where: { id: existing.id },
      data: {
        isDemo: true,
        username: DEMO_USERNAME,
        about: DEMO_ABOUT,
        ...(passwordOk ? {} : { password: await bcrypt.hash(DEMO_PASSWORD, 12) }),
      },
    });
    console.log(`Demo user ready (${DEMO_EMAIL})`);
    return;
  }

  const handleOwner = await prisma.user.findUnique({ where: { handler: DEMO_HANDLE }, select: { id: true } });
  if (handleOwner) {
    console.warn(`Handle "${DEMO_HANDLE}" belongs to another account; demo user not created.`);
    return;
  }

  await prisma.user.create({
    data: {
      email: DEMO_EMAIL,
      username: DEMO_USERNAME,
      handler: DEMO_HANDLE,
      password: await bcrypt.hash(DEMO_PASSWORD, 12),
      about: DEMO_ABOUT,
      isDemo: true,
    },
  });
  console.log(`Demo user created (${DEMO_EMAIL})`);
};

main()
  .catch((error: unknown) => {
    console.error("Failed to ensure demo user (continuing)", error);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
