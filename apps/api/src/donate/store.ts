import type { DonatePageRecord } from "./page.js";

export interface DonatePageStore {
  read(operatorId: string): Promise<DonatePageRecord | null>;
  write(operatorId: string, record: DonatePageRecord): Promise<void>;
  /** The earliest operator's page. This install is single-operator. */
  readPublic(): Promise<DonatePageRecord | null>;
}

export function createMemoryDonatePageStore(): DonatePageStore {
  const rows = new Map<string, DonatePageRecord>();
  return {
    async read(operatorId) {
      const row = rows.get(operatorId);
      return row === undefined ? null : clone(row);
    },
    async write(operatorId, record) {
      rows.set(operatorId, clone(record));
    },
    async readPublic() {
      const first = rows.values().next();
      return first.done ? null : clone(first.value);
    },
  };
}

function clone(record: DonatePageRecord): DonatePageRecord {
  return {
    ...record,
    socialLinks: record.socialLinks.map((link) => ({ ...link })),
    presetAmounts: [...record.presetAmounts],
  };
}
