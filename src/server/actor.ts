import type { Role } from "@/lib/permissions";

/** The logged-in user, as every service function receives it. */
export interface Actor {
  id: number;
  role: Role;
  name: string;
  username: string;
  /** Owner-chosen permissions; null/undefined = the role's defaults. */
  perms?: string[] | null;
}
