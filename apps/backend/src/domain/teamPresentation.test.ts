import { describe, expect, it } from 'vitest';
import { resolveTeamPresentation, type ClubIdentity, type TeamIdentity } from './teamPresentation.js';

const club: ClubIdentity = {
  name: 'Pirates',
  shortName: 'PIR',
  branding: { logoUrl: 'https://example.test/pirates.svg', primaryColor: '#123456', secondaryColor: '#ABCDEF' },
};
const team: TeamIdentity = {
  ageGroupLabel: 'U16',
  teamName: 'Pride',
  titlePrefix: null,
  titleSuffix: null,
  titleOverride: null,
  shortNameOverride: null,
};

describe('team branding inheritance', () => {
  it('builds default names and inherits live club branding', () => {
    expect(resolveTeamPresentation(club, team)).toEqual({
      name: 'Pirates U16 Pride',
      shortName: 'PIR U16 Pride',
      ...club.branding,
    });
    expect(resolveTeamPresentation({
      ...club,
      branding: { ...club.branding, logoUrl: 'https://example.test/new.svg' },
    }, team).logoUrl).toBe('https://example.test/new.svg');
  });

  it('supports independent overrides and an explicit cleared logo', () => {
    expect(resolveTeamPresentation(club, { ...team, teamName: 'Roar' }, {
      logoMode: 'clear', logoUrl: null,
      primaryColorMode: 'override', primaryColor: '#FF0000',
      secondaryColorMode: 'inherit', secondaryColor: null,
    })).toMatchObject({
      name: 'Pirates U16 Roar',
      logoUrl: null,
      primaryColor: '#FF0000',
      secondaryColor: '#ABCDEF',
    });
  });

  it('supports prefixes, suffixes and full-name overrides', () => {
    expect(resolveTeamPresentation(club, { ...team, titlePrefix: 'Young', titleSuffix: 'Elite' }).name)
      .toBe('Young Pirates U16 Pride Elite');
    expect(resolveTeamPresentation(club, { ...team, teamName: '', titleSuffix: 'Roar' }).name)
      .toBe('Pirates U16 Roar');
    expect(resolveTeamPresentation(club, {
      ...team,
      titleOverride: 'Pirates Youngsters',
      shortNameOverride: 'YNG',
    })).toMatchObject({ name: 'Pirates Youngsters', shortName: 'YNG' });
  });
});
