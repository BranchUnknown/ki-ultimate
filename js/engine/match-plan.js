// Match policy for the new engine. No arcade board, globals, or fighter-slot assumptions.
(function () {
  'use strict';
  const ULTIMATE = 'ultimate', CLASSIC = 'classic';
  function fighters(pick) {
    if (!Array.isArray(pick) || pick.length !== 2) throw new Error('A match needs two fighters');
    return pick.map((p) => {
      const f = p && p.char;
      if (!f || !KIRoster.cast.some((c) => c.id === f.id && c.game === f.game)) throw new Error('Unknown fighter');
      const color = p.color === undefined ? (globalThis.KIPreferredColors?.color(f) ?? (f.defaultColor || 0)) : p.color;
      if (!Number.isInteger(color) || color < 0 || color > 5) throw new Error('Invalid fighter color');
      return Object.freeze({ id: f.id, game: f.game, color, cpu: !!p.cpu });
    });
  }
  function selection(pick) {
    const fs = fighters(pick), same = fs[0].game === fs[1].game;
    return Object.freeze({ defaultMode: ULTIMATE, prompt: same, choices: Object.freeze([
      Object.freeze({ mode: ULTIMATE, label: 'Use Ultimate Engine' }),
      ...(same ? [Object.freeze({ mode: CLASSIC, label: 'Use Classic Rules' })] : []),
    ]) });
  }
  function stages(pick, mode = ULTIMATE) {
    const fs = fighters(pick);
    if (mode !== ULTIMATE && mode !== CLASSIC) throw new Error('Unknown match mode');
    if (mode === CLASSIC && fs[0].game !== fs[1].game) throw new Error('Classic requires fighters from the same game');
    const games = mode === CLASSIC ? [fs[0].game] : [1, 2];
    return Object.freeze(games.flatMap((game) => KIRoster.stages[game].map((s) =>
      Object.freeze({ ...s, id: 'ki' + game + ':' + s.n }))));
  }
  // Stage identity includes its source game: KI1 stage 0 and KI2 stage 0 are different stages.
  // Random is resolved before creating the plan; rematches retain an explicit stage identity.
  function create(pick, { mode = ULTIMATE, stageId } = {}) {
    const fs = fighters(pick), allowed = stages(pick, mode);
    const stage = allowed.find((s) => s.id === stageId);
    if (!stage) throw new Error('Choose a stage available for this match mode');
    return Object.freeze({ version: 1, mode, engine: mode === CLASSIC ? 'classic-ki' + fs[0].game : ULTIMATE,
      fighters: Object.freeze(fs), stage });
  }
  globalThis.KIMatchPlan = Object.freeze({ selection, stages, create });
})();
