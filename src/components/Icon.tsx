/** Small line icons drawn inline (no icon font or package), coloured by `currentColor`. */

const c = (cx: number, cy: number, r: number) =>
  `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;

const PATHS = {
  dashboard: "M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z",
  summary: "M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h6",
  challan: `M2 6h12v10H2zM14 9h4l3 3v4h-7${c(6, 18.5, 2)}${c(17, 18.5, 2)}`,
  transfer: "M4 7h15M15 3l4 4-4 4M20 17H5M9 13l-4 4 4 4",
  bardana: "M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8",
  parties: `${c(9, 8, 3.2)}M2.5 20c0-3.6 2.9-6.2 6.5-6.2s6.5 2.6 6.5 6.2${c(17.5, 9, 2.5)}M17 14c2.6.3 4.5 2.6 4.5 5.5`,
  products: "M12 7.5C9 5.5 4 6.5 4 12.5c0 4.5 3 8.5 5 8.5 1 0 2-.6 3-.6s2 .6 3 .6c2 0 5-4 5-8.5 0-6-5-7-8-5zM12 7.5c0-2 1-4 3.5-4.5",
  rates: `M3 12V3h9l9 9-9 9z${c(7.5, 7.5, 1.5)}`,
  areas: `M12 22s7-6.5 7-12a7 7 0 0 0-14 0c0 5.5 7 12 7 12z${c(12, 10, 2.5)}`,
  accounts: "M5 4.5A1.5 1.5 0 0 1 6.5 3H20v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H20v-3M9 7.5h7M9 11h5",
  cashbook: `M2 6h20v12H2z${c(12, 12, 2.6)}M6 9.5v5M18 9.5v5`,
  vouchers: "M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM9 8h6M9 12h6M9 16h4",
  reports: "M3 21h18M6 17v-5M11 17V6M16 17v-8M21 17v-3",
  review: `${c(12, 12, 9)}M8.5 12.2l2.4 2.4 4.6-4.8`,
  settings: `M3 6h9M17 6h4M3 12h3M11 12h10M3 18h12M20 18h1${c(14.5, 6, 2.2)}${c(8.5, 12, 2.2)}${c(17.5, 18, 2.2)}`,
  plus: "M12 5v14M5 12h14",
  print: "M6 9V3h12v6M6 17H3v-8h18v8h-3M6 13h12v8H6z",
  pdf: "M12 3v12M7 10l5 5 5-5M4 21h16",
  whatsapp: "M20.5 11.5a8.5 8.5 0 0 1-12.4 7.6L3 20.5l1.5-4.8A8.5 8.5 0 1 1 20.5 11.5zM9 9c0 3 2.5 6 6 6",
  logout: "M14 4h5v16h-5M10 16.5 5.5 12 10 7.5M5.5 12H15",
  language: `${c(12, 12, 9)}M3 12h18M12 3c3.2 3.6 3.2 14.4 0 18M12 3c-3.2 3.6-3.2 14.4 0 18`,
  user: `${c(12, 8, 4)}M4 21c0-4.2 3.6-7 8-7s8 2.8 8 7`,
  calendar: "M3 5h18v16H3zM3 10h18M8 3v4M16 3v4",
  draft: "M4 20h4L20 8l-4-4L4 16zM13.5 6.5l4 4",
  receivable: "M17 7 7 17M7 9v8h8",
  payable: "M7 17 17 7M9 7h8v8",
  profit: "M3 17l6-6 4 4 8-8M15 7h6v6",
  wallet: `M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 7l12-4v4${c(16.5, 13.5, 1.3)}`,
  backup: "M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
  search: `${c(10.5, 10.5, 6.5)}M15.5 15.5 21 21`,
  save: "M5 3h11l3 3v15H5zM8 3v5h7V3M8 21v-7h8v7",
  moon: "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z",
  sun: `${c(12, 12, 4)}M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4`,
  expense: `M4 4h16v6H4z${c(12, 7, 1.4)}M12 13v8M8.5 17.5 12 21l3.5-3.5`,
} as const;

export type IconName = keyof typeof PATHS;

/** Icons that point a direction and should mirror in Urdu (RTL). */
const FLIP: ReadonlySet<IconName> = new Set(["logout", "transfer"]);

export function Icon({ name, size = 20, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      className={`icon${FLIP.has(name) ? " flip" : ""}${className ? ` ${className}` : ""}`}
      width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
