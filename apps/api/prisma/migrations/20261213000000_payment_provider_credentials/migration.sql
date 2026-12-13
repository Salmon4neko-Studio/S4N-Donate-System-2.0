-- Provider-level payment credentials. Data is copied from per-plugin rows
-- in application code (decrypt with the old AAD, seal with the new one).
-- The old plugin rows stay in place for this release.

CREATE TABLE "PaymentProviderSecret" (
    "providerId" TEXT NOT NULL,
    "fieldKey" TEXT NOT NULL,
    "ciphertext" BYTEA NOT NULL,
    "iv" BYTEA NOT NULL,
    "authTag" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentProviderSecret_pkey" PRIMARY KEY ("providerId","fieldKey")
);

CREATE TABLE "PaymentProviderConfig" (
    "providerId" TEXT NOT NULL,
    "environment" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentProviderConfig_pkey" PRIMARY KEY ("providerId")
);
