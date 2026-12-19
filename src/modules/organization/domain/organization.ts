export const ORGANIZATION_STATUSES = ["ACTIVE", "SUSPENDED"] as const;
export type OrganizationStatus = (typeof ORGANIZATION_STATUSES)[number];

export interface Organization {
  readonly id: string;
  readonly slug: string;
  readonly displayName: string;
  readonly region: string;
  readonly municipality: string;
  readonly publicDescription: string;
  readonly publicContactEmail: string;
  readonly status: OrganizationStatus;
}

export interface PublicOrganizationSummary {
  readonly id: string;
  readonly slug: string;
  readonly displayName: string;
  readonly municipality: string;
}

export function isOrganizationActive(organization: Pick<Organization, "status">): boolean {
  return organization.status === "ACTIVE";
}

export function toPublicOrganizationSummary(
  organization: Pick<Organization, "id" | "slug" | "displayName" | "municipality">,
): PublicOrganizationSummary {
  return {
    id: organization.id,
    slug: organization.slug,
    displayName: organization.displayName,
    municipality: organization.municipality,
  };
}
