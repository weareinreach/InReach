-- AlterTable
ALTER TABLE "PhoneType" ADD COLUMN     "descriptionGuidance" TEXT,
ADD COLUMN     "descriptionRequired" BOOLEAN NOT NULL DEFAULT false;
