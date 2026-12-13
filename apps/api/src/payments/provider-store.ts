import type { PrismaClient } from "../../generated/prisma/client.js";
import type { SealedSecret } from "../crypto/secret-box.js";

export interface PaymentProviderStore {
  readConfiguredKeys(providerId: string): Promise<string[]>;
  readEnvironment(providerId: string): Promise<string | null>;
  readSealed(providerId: string): Promise<Record<string, SealedSecret>>;
  writeSecrets(providerId: string, secrets: Record<string, SealedSecret>): Promise<void>;
  writeEnvironment(providerId: string, environment: string): Promise<void>;
  /** Drops sealed fields. Used when an operator disconnects an OAuth account. */
  deleteSecrets(providerId: string, fieldKeys: readonly string[]): Promise<void>;
}

export function createMemoryProviderStore(): PaymentProviderStore {
  const secrets = new Map<string, Record<string, SealedSecret>>();
  const environments = new Map<string, string>();

  return {
    async readConfiguredKeys(providerId) {
      return Object.keys(secrets.get(providerId) ?? {});
    },
    async readEnvironment(providerId) {
      return environments.get(providerId) ?? null;
    },
    async readSealed(providerId) {
      const row = secrets.get(providerId) ?? {};
      return Object.fromEntries(
        Object.entries(row).map(([key, sealed]) => [
          key,
          {
            ciphertext: new Uint8Array(sealed.ciphertext),
            iv: new Uint8Array(sealed.iv),
            authTag: new Uint8Array(sealed.authTag),
          },
        ]),
      );
    },
    async writeSecrets(providerId, input) {
      const current = secrets.get(providerId) ?? {};
      secrets.set(providerId, { ...current, ...input });
    },
    async writeEnvironment(providerId, environment) {
      environments.set(providerId, environment);
    },
    async deleteSecrets(providerId, fieldKeys) {
      const current = secrets.get(providerId);
      if (current === undefined) return;
      const next = { ...current };
      for (const fieldKey of fieldKeys) delete next[fieldKey];
      secrets.set(providerId, next);
    },
  };
}

export function createPrismaProviderStore(prisma: PrismaClient): PaymentProviderStore {
  return {
    async readConfiguredKeys(providerId) {
      const rows = await prisma.paymentProviderSecret.findMany({
        where: { providerId },
        select: { fieldKey: true },
      });
      return rows.map((row) => row.fieldKey);
    },
    async readEnvironment(providerId) {
      const row = await prisma.paymentProviderConfig.findUnique({ where: { providerId } });
      return row?.environment ?? null;
    },
    async readSealed(providerId) {
      const rows = await prisma.paymentProviderSecret.findMany({ where: { providerId } });
      const sealed: Record<string, SealedSecret> = {};
      for (const row of rows) {
        sealed[row.fieldKey] = {
          ciphertext: row.ciphertext,
          iv: row.iv,
          authTag: row.authTag,
        };
      }
      return sealed;
    },
    async writeSecrets(providerId, input) {
      await prisma.$transaction(async (tx) => {
        for (const [fieldKey, sealed] of Object.entries(input)) {
          const data = {
            ciphertext: Buffer.from(sealed.ciphertext),
            iv: Buffer.from(sealed.iv),
            authTag: Buffer.from(sealed.authTag),
          };
          await tx.paymentProviderSecret.upsert({
            where: { providerId_fieldKey: { providerId, fieldKey } },
            create: { providerId, fieldKey, ...data },
            update: data,
          });
        }
      });
    },
    async writeEnvironment(providerId, environment) {
      await prisma.paymentProviderConfig.upsert({
        where: { providerId },
        create: { providerId, environment },
        update: { environment },
      });
    },
    async deleteSecrets(providerId, fieldKeys) {
      if (fieldKeys.length === 0) return;
      await prisma.paymentProviderSecret.deleteMany({
        where: { providerId, fieldKey: { in: [...fieldKeys] } },
      });
    },
  };
}
