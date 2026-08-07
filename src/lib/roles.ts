export const VENUE_ROLES = [
  { value: "owner", label: "Dono do campo" },
  { value: "manager", label: "Gerente do campo" },
] as const;

export type VenueRoleValue = (typeof VENUE_ROLES)[number]["value"];
