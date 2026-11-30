// POKADUEL V34.12G — non-régression des données de récompenses.
// Exécution : node --test tests/rewards-persistence.test.cjs
// Test unitaire isolé : aucune connexion, aucun profil réel, aucun lancement serveur.
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const vm = require('node:vm');

const source = readFileSync(join(__dirname, '..', 'bootstrap.js'), 'utf8');
function section(start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a + 1);
  assert.ok(a >= 0 && b > a, 'Fonction serveur introuvable : ' + start);
  return source.slice(a, b);
}
const merge = vm.runInNewContext(
  section('function nn(', 'function normalizeSharedStats(') +
  section('function preserveProfileProgress(', 'async function load(h)') +
  '\npreserveProfileProgress;', {}, { timeout: 1000 }
);
const before = {
  progression: { xp: 400, perfectWeeks: { w: true } },
  dailyHistory: { totalStars: 8, validatedDays: ['2026-11-29'], weeklyRewards: ['w1'] },
  prestigeSync: { prestige: { dominationBest: 5, royals: 2, modesWon: ['solo'] }, days: ['2026-11-29'] },
  dailyHistoryV3326: { totalStars: 8, weeklyBonusRewards: ['w1'], validatedDays: ['2026-11-29'] }
};
const stale = {
  progression: { xp: 100, perfectWeeks: { w: false } },
  dailyHistory: { totalStars: 1, validatedDays: ['2026-11-30'], weeklyRewards: [] },
  prestigeSync: { prestige: { dominationBest: 1, royals: 0, modesWon: ['multi'] }, days: ['2026-11-30'] },
  dailyHistoryV3326: { totalStars: 2, weeklyBonusRewards: [], validatedDays: ['2026-11-30'] }
};
const merged = merge(before, stale);
test('XP : aucune régression', () => assert.equal(merged.progression.xp, 400));
test('Semaine parfaite : validation conservée', () => assert.equal(merged.progression.perfectWeeks.w, true));
test('Étoiles : solde cumulatif conservé', () => assert.equal(merged.dailyHistory.totalStars, 8));
test('Jours validés : fusion sans perte', () => assert.equal([...merged.dailyHistory.validatedDays].sort().join(','), '2026-11-29,2026-11-30'));
test('Récompenses hebdomadaires : conservées', () => assert.ok(merged.dailyHistory.weeklyRewards.includes('w1')));
test('Domination : meilleur résultat conservé', () => assert.equal(merged.prestigeSync.prestige.dominationBest, 5));
test('Quintes royales : compteur conservé', () => assert.equal(merged.prestigeSync.prestige.royals, 2));
test('Modes gagnés : fusion sans perte', () => assert.equal([...merged.prestigeSync.prestige.modesWon].sort().join(','), 'multi,solo'));
test('Bonus hebdomadaire V3326 : conservé', () => assert.ok(merged.dailyHistoryV3326.weeklyBonusRewards.includes('w1')));
test('Étoiles V3326 : conservées', () => assert.equal(merged.dailyHistoryV3326.totalStars, 8));
// Ces tests ne couvrent pas les seuils de déblocage, le rendu des badges,
// les inventaires cosmétiques ni l'équipement dans le client HTML.
