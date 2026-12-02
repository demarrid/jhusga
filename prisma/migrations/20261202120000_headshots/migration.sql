-- CreateTable
CREATE TABLE "Headshot" (
    "localPart" TEXT NOT NULL,
    "driveFileId" TEXT NOT NULL,
    "sourceModifiedTime" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "bytes" BYTEA NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Headshot_pkey" PRIMARY KEY ("localPart")
);

