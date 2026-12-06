export type InheritanceMode = 'inherit' | 'override' | 'clear';

export interface Branding {
  logoUrl: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
}

export interface BrandingOverride {
  logoMode: InheritanceMode;
  logoUrl: string | null;
  primaryColorMode: InheritanceMode;
  primaryColor: string | null;
  secondaryColorMode: InheritanceMode;
  secondaryColor: string | null;
}

export interface ClubIdentity {
  name: string;
  shortName: string | null;
  branding: Branding;
}

export interface TeamIdentity {
  variantCode: string;
  titlePrefix: string | null;
  titleSuffix: string | null;
  titleOverride: string | null;
  shortNameOverride: string | null;
  ageGroupLabel: string;
}

export interface TeamPresentation extends Branding {
  name: string;
  shortName: string;
}

function valueWithOverride(
  fallback: string | null,
  mode: InheritanceMode,
  override: string | null,
): string | null {
  if (mode === 'clear') return null;
  if (mode === 'override') return override;
  return fallback;
}

function tokens(...values: Array<string | null | undefined>): string {
  return values.map((value) => value?.trim()).filter(Boolean).join(' ');
}

export function resolveTeamPresentation(
  club: ClubIdentity,
  team: TeamIdentity,
  overrides?: BrandingOverride | null,
): TeamPresentation {
  const baseName = tokens(club.name, team.ageGroupLabel, team.variantCode);
  const name = team.titleOverride || tokens(team.titlePrefix, baseName, team.titleSuffix);
  const shortName =
    team.shortNameOverride || tokens(club.shortName || club.name, team.ageGroupLabel, team.variantCode);

  if (!overrides) return { name, shortName, ...club.branding };

  return {
    name,
    shortName,
    logoUrl: valueWithOverride(club.branding.logoUrl, overrides.logoMode, overrides.logoUrl),
    primaryColor: valueWithOverride(
      club.branding.primaryColor,
      overrides.primaryColorMode,
      overrides.primaryColor,
    ),
    secondaryColor: valueWithOverride(
      club.branding.secondaryColor,
      overrides.secondaryColorMode,
      overrides.secondaryColor,
    ),
  };
}
