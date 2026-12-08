import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MISSIONS, progress } from '../src/core/missions.js';
import { clone, refreshLeases } from '../src/core/net.js';

for (const m of MISSIONS) {
  test(`missão "${m.title}": começa incompleta e a solução cumpre todos os objetivos`, () => {
    const t = m.build();
    const before = progress(m, t);
    assert.ok(before.some((x) => !x), 'já começou resolvida');
    const s = clone(t); // a missão tem que funcionar depois de salvar/carregar (JSON)
    m.solve(s);
    refreshLeases(s);
    const after = progress(m, s);
    assert.deepEqual(after, m.goals.map(() => true), `objetivos: ${m.goals.filter((_, i) => !after[i]).map((g) => g.text).join(' | ')}`);
    assert.ok(m.hints.length && m.teach && m.story);
  });
}
