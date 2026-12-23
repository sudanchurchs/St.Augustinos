import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampMaxViolations,
  computeAiCheatRiskAssessment,
  createAntiCheatViolation,
  detectBulkTextInsertion,
  detectSplitScreenResize,
  doesViolationCountTowardLock,
  formatAntiCheatStatusArabic,
  getAntiCheatPolicy,
  getBlockedShortcutLabel,
  isAnyAntiCheatEnabled,
} from './antiCheat';

test('policy helpers clamp max violations and respect independent toggles', () => {
  assert.equal(clampMaxViolations(undefined), 1);
  assert.equal(clampMaxViolations(0), 1);
  assert.equal(clampMaxViolations(-3), 1);
  assert.equal(clampMaxViolations(3), 3);
  assert.equal(clampMaxViolations(99), 5);

  const off = getAntiCheatPolicy({});
  assert.equal(off.antiCheatEnabled, false);
  assert.equal(off.aiAntiCheatEnabled, false);
  assert.equal(off.maxViolations, 1);
  assert.equal(isAnyAntiCheatEnabled(off), false);

  const generalOnly = getAntiCheatPolicy({ antiCheatEnabled: true, antiCheatMaxViolations: 2 });
  assert.equal(isAnyAntiCheatEnabled(generalOnly), true);
  assert.equal(doesViolationCountTowardLock('tab_hidden', generalOnly), true);
  assert.equal(doesViolationCountTowardLock('page_leave', generalOnly), true);
  assert.equal(doesViolationCountTowardLock('rapid_paste_burst', generalOnly), false);
  assert.equal(doesViolationCountTowardLock('copy_attempt', generalOnly), false);

  const aiOnly = getAntiCheatPolicy({ aiAntiCheatEnabled: true, antiCheatMaxViolations: 1 });
  assert.equal(isAnyAntiCheatEnabled(aiOnly), true);
  assert.equal(doesViolationCountTowardLock('rapid_paste_burst', aiOnly), true);
  assert.equal(doesViolationCountTowardLock('synthetic_input', aiOnly), true);
  assert.equal(doesViolationCountTowardLock('ai_extension_detected', aiOnly), true);
  assert.equal(doesViolationCountTowardLock('tab_hidden', aiOnly), true);
});

test('detectSplitScreenResize and detectBulkTextInsertion identify suspicious activity accurately', () => {
  assert.equal(detectSplitScreenResize(1280, 1200), false);
  assert.equal(detectSplitScreenResize(1280, 880), true); // 31% drop
  assert.equal(detectSplitScreenResize(360, 200), false); // baseline too small (phone)
  assert.equal(detectSplitScreenResize(800, 720), false); // drop < 120px

  assert.equal(detectBulkTextInsertion(0, 25, 100), true);
  assert.equal(detectBulkTextInsertion(10, 25, 120), true);
  assert.equal(detectBulkTextInsertion(10, 25, 500), false);
  assert.equal(detectBulkTextInsertion(10, 15, 50), false);
});

test('getBlockedShortcutLabel blocks general and AI search shortcuts according to policy', () => {
  const generalOnly = getAntiCheatPolicy({ antiCheatEnabled: true, aiAntiCheatEnabled: false });
  const both = getAntiCheatPolicy({ antiCheatEnabled: true, aiAntiCheatEnabled: true });

  assert.ok(getBlockedShortcutLabel({ key: 'c', ctrlKey: true }, generalOnly));
  assert.ok(getBlockedShortcutLabel({ key: 'v', metaKey: true }, generalOnly));
  assert.ok(getBlockedShortcutLabel({ key: 'F12' }, generalOnly));
  assert.ok(getBlockedShortcutLabel({ key: 'PrintScreen' }, generalOnly));
  assert.ok(getBlockedShortcutLabel({ key: 'I', ctrlKey: true, shiftKey: true }, generalOnly));

  assert.equal(getBlockedShortcutLabel({ key: 'f', ctrlKey: true }, generalOnly), null);
  assert.equal(getBlockedShortcutLabel({ key: 't', ctrlKey: true }, generalOnly), null);

  assert.ok(getBlockedShortcutLabel({ key: 'f', ctrlKey: true }, both));
  assert.ok(getBlockedShortcutLabel({ key: 'k', ctrlKey: true }, both));
  assert.ok(getBlockedShortcutLabel({ key: 't', ctrlKey: true }, both));
});

test('computeAiCheatRiskAssessment and formatAntiCheatStatusArabic produce accurate risk scores', () => {
  const clean = computeAiCheatRiskAssessment([], { durationSeconds: 180, questionCount: 10, locked: false });
  assert.equal(clean.score, 0);
  assert.equal(clean.level, 'low');
  assert.deepEqual(clean.flags, []);
  assert.equal(formatAntiCheatStatusArabic({}), 'سليمة');

  const violations = [
    createAntiCheatViolation({ type: 'tab_hidden', source: 'general' }),
    createAntiCheatViolation({ type: 'ai_extension_detected', source: 'ai' }),
  ];
  const critical = computeAiCheatRiskAssessment(violations, {
    durationSeconds: 10,
    questionCount: 10,
    locked: true,
  });
  assert.equal(critical.score, 100);
  assert.equal(critical.level, 'critical');
  assert.ok(critical.flags.length >= 3);

  assert.equal(
    formatAntiCheatStatusArabic({ antiCheatLocked: true, antiCheatViolations: violations, aiCheatRiskScore: 100 }),
    'مغلقة بسبب مخالفة منع الغش'
  );
  assert.ok(
    formatAntiCheatStatusArabic({
      antiCheatLocked: false,
      antiCheatViolations: [createAntiCheatViolation({ type: 'copy_attempt', source: 'general' })],
      aiCheatRiskScore: 18,
      aiCheatRiskLevel: 'low',
    }).includes('مخالفات: 1')
  );
});
