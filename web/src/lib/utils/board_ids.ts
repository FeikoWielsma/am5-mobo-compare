/** Boards the spreadsheet renamed. Links and saved selections may still hold the old id. */
const RENAMED: Record<string, string> = {
  'ASUS_PRIME_B840M-K': 'ASUS_PRIME_B840M-K_-CSM',
  'Gigabyte_B850M_FORCE_rev_1.0': 'Gigabyte_B850M_FORCE_rev_1.0_1.2',
  'Gigabyte_B850M_FORCE_WIFI6E_rev_1.0': 'Gigabyte_B850M_FORCE_WIFI6E_rev_1.0_1.2'
};

export const currentId = (id: string): string => RENAMED[id] ?? id;
