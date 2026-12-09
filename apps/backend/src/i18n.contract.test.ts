import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const readLocale = (lang: string) => JSON.parse(readFileSync(
  new URL('../../admin/src/i18n/locales/' + lang + '.json', import.meta.url), 'utf8',
)) as { ui: Record<string, string> };

describe('Ionic i18n locale contracts', () => {
  const de = readLocale('de').ui;
  const en = readLocale('en').ui;
  const sv = readLocale('sv').ui;
  it('has matching nonempty keys for de, en and sv', () => {
    const base = Object.keys(en).sort();
    expect(base.length).toBeGreaterThan(150);
    for (const locale of [de, sv]) {
      expect(Object.keys(locale).sort()).toEqual(base);
    }
    for (const locale of [de, en, sv]) {
      expect(Object.values(locale).every((text) => typeof text === 'string' && text.trim())).toBe(true);
    }
  });
  it('has shared primary navigation and language keys', () => {
    for (const key of ['club', 'teams', 'playersRoster', 'coaches', 'competitions',
      'games', 'clubsTeams', 'settings', 'language', 'german', 'english', 'swedish']) {
      expect(de[key]).toBeTruthy();
      expect(en[key]).toBeTruthy();
      expect(sv[key]).toBeTruthy();
    }
  });
  it('resolves all UI translation keys referenced by the application', () => {
    const sourceFiles = [
      'App.vue', 'components/ClubEditor.vue', 'components/TeamEditor.vue',
      'components/PlayersManager.vue', 'components/CoachesManager.vue',
      'components/CompetitionsManager.vue', 'components/GamesManager.vue',
      'components/OpponentDirectory.vue', 'components/OpponentsManager.vue',
      'components/SeasonsManager.vue', 'components/StatSettings.vue',
      'services/auth.ts',
    ];
    const used = new Set<string>();
    for (const file of sourceFiles) {
      const content = readFileSync(
        new URL('../../admin/src/' + file, import.meta.url), 'utf8',
      );
      for (const match of content.matchAll(/(?:t|translate)\('ui\.([A-Za-z][A-Za-z0-9]*)'\)/g)) {
        used.add(match[1]);
      }
    }
    expect(used.size).toBeGreaterThan(140);
    for (const key of used) {
      expect(en, 'Missing EN key: ' + key).toHaveProperty(key);
      expect(de, 'Missing DE key: ' + key).toHaveProperty(key);
      expect(sv, 'Missing SV key: ' + key).toHaveProperty(key);
    }
  });
});
