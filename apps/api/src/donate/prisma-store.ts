import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import { parseStoredDonatePage, type DonatePageRecord } from "./page.js";
import type { DonatePageStore } from "./store.js";
import type { DonationLimits } from "../payments/plan.js";

export function createPrismaDonatePageStore(prisma: PrismaClient, bounds: DonationLimits): DonatePageStore {
  return {
    async read(operatorId) {
      const row = await prisma.donatePage.findUnique({ where: { operatorId } });
      return row === null ? null : parseStoredDonatePage(row, bounds);
    },
    async write(operatorId, record) {
      const data = toData(record);
      await prisma.donatePage.upsert({
        where: { operatorId },
        create: { operatorId, ...data },
        update: data,
      });
    },
    async readPublic() {
      const operator = await prisma.operator.findFirst({
        orderBy: { createdAt: "asc" },
        select: { id: true },
      });
      if (operator === null) return null;
      const row = await prisma.donatePage.findUnique({ where: { operatorId: operator.id } });
      return row === null ? null : parseStoredDonatePage(row, bounds);
    },
  };
}

function toData(record: DonatePageRecord): {
  title: string;
  siteName: string | null;
  bio: string;
  accentColor: string;
  backgroundKind: string;
  backgroundColor: string;
  bannerFile: string | null;
  avatarFile: string | null;
  backgroundFile: string | null;
  socialLinks: Prisma.InputJsonValue;
  presetAmounts: Prisma.InputJsonValue;
  minAmount: number;
} {
  return {
    title: record.title,
    siteName: record.siteName,
    bio: record.bio,
    accentColor: record.accentColor,
    backgroundKind: record.backgroundKind,
    backgroundColor: record.backgroundColor,
    bannerFile: record.bannerFile,
    avatarFile: record.avatarFile,
    backgroundFile: record.backgroundFile,
    socialLinks: record.socialLinks as unknown as Prisma.InputJsonValue,
    presetAmounts: record.presetAmounts as unknown as Prisma.InputJsonValue,
    minAmount: record.minAmount,
  };
}
