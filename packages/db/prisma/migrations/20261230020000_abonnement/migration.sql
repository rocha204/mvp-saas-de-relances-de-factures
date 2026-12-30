-- AlterTable
ALTER TABLE "User" ADD COLUMN     "stripeCustomerId" TEXT,
ADD COLUMN     "subscriptionCancelAt" TIMESTAMP(3),
ADD COLUMN     "subscriptionPeriodEnd" TIMESTAMP(3),
ADD COLUMN     "subscriptionStatus" TEXT,
ADD COLUMN     "trialEndsAt" TIMESTAMP(3);

-- Les comptes déjà créés reçoivent 14 jours d'essai à partir de la migration.
UPDATE "User" SET "trialEndsAt" = (now() AT TIME ZONE 'UTC') + INTERVAL '14 days';
ALTER TABLE "User" ALTER COLUMN "trialEndsAt" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "User_stripeCustomerId_key" ON "User"("stripeCustomerId");
