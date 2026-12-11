-- Public donate page settings. Existing operators keep the built-in look
-- until they save. Image files are not stored in this table.

CREATE TABLE "DonatePage" (
    "operatorId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "bio" TEXT NOT NULL,
    "accentColor" TEXT NOT NULL,
    "backgroundKind" TEXT NOT NULL,
    "backgroundColor" TEXT NOT NULL,
    "bannerFile" TEXT,
    "avatarFile" TEXT,
    "backgroundFile" TEXT,
    "socialLinks" JSONB NOT NULL,
    "presetAmounts" JSONB NOT NULL,
    "minAmount" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DonatePage_pkey" PRIMARY KEY ("operatorId")
);

ALTER TABLE "DonatePage" ADD CONSTRAINT "DonatePage_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "Operator"("id") ON DELETE CASCADE ON UPDATE CASCADE;
