function draftEngine(model) {
  const heroes = Object.keys(model.heroesZh).sort();
  const totals = Object.fromEntries(heroes.map(hero => [hero, 0]));
  const mapTotals = {};
  for (const [map, counts] of Object.entries(model.mapSets)) {
    mapTotals[map] = Object.values(counts).reduce((sum, count) => sum + count, 0) / 6;
    for (const [hero, count] of Object.entries(counts)) totals[hero] += count;
  }

  const count = (map, hero) => model.mapSets[map][hero] || 0;
  const weight = (type, ...keys) => (model.w[[type, ...keys].join("|")] || 0) * model.scale[type];
  const pair = (type, a, b, ...keys) => a < b ? weight(type, ...keys, a, b) : a > b ? -weight(type, ...keys, b, a) : 0;
  const byScore = (a, b) => b.score - a.score;
  const sum = rows => rows.reduce((total, row) => total + row.score, 0);

  function onMap(map) {
    const candidates = heroes.filter(hero => count(map, hero) >= 5);
    const confidence = {};
    for (const hero of heroes) {
      const n = count(map, hero);
      const enough = mapTotals[map] >= 300;
      const share = enough ? n / mapTotals[map] : totals[hero] / model.sets;
      const banRate = (enough ? model.banRate.map[map] || model.banRate.overall : model.banRate.overall)[hero] || 0;
      const availableShare = share / Math.max(.1, 1 - banRate);
      confidence[hero] = n / (n + 40) * availableShare / (availableShare + .02);
    }

    // Pair terms are reused thousands of times during the one-move search.
    const matchup = Object.fromEntries(heroes.map(a => {
      const ca = model.classes[a];
      return [a, Object.fromEntries(heroes.map(b => {
        const cb = model.classes[b];
        return [b, pair("v", a, b) + pair("c", ca, cb) + pair("vm", a, b, map) + pair("cm", ca, cb, map)];
      }))];
    }));

    const fitted = Object.fromEntries(heroes.map(hero => [hero, {
      base: weight("b", hero),
      map: weight("m", map, hero),
      reliability: Math.max(totals[hero], count(map, hero) * Object.keys(mapTotals).length),
    }]));

    function score(hero, team, foes) {
      const trust = confidence[hero];
      const base = fitted[hero].base * trust;
      const terrain = fitted[hero].map * trust * 1.5;
      const allies = team.map(ally => [ally, weight("s", ...[hero, ally].sort()) * trust]);
      const versus = foes.map(foe => {
        const edge = matchup[hero][foe];
        return [foe, edge * (edge > 0 ? 2.25 * trust : 3)];
      });
      return {hero, base, terrain, allies, versus,
        score: base + terrain + [...allies, ...versus].reduce((total, [, impact]) => total + impact, 0)};
    }

    const free = blocked => candidates.filter(hero => !blocked.has(hero));
    const permitted = (hero, pool) => !pool || pool.has(hero);
    const counters = (hero, blocked, pool) => free(blocked)
      .filter(foe => foe !== hero && permitted(foe, pool))
      .map(foe => ({hero: foe, score: matchup[foe][hero] * confidence[foe]}))
      .filter(row => row.score >= .03).sort(byScore).slice(0, 3).map(row => row.hero);

    function picks(team, foes, blocked, pool, foePool, only) {
      const available = free(blocked);
      const ours = available.filter(hero => permitted(hero, pool));
      const theirs = available.filter(hero => permitted(hero, foePool));
      const left = 3 - foes.length;
      if (!left) return (only || ours).map(hero => score(hero, team, foes)).sort(byScore);
      const topAnswers = teamToFace => theirs.map(hero => score(hero, foes, teamToFace)).sort(byScore);
      const baseline = topAnswers(team).slice(0, left);
      const baseSum = sum(baseline);
      const raw = new Map();
      let totalTrust = 0;
      let totalImpact = 0;
      for (const hero of new Set([...ours, ...(only || [])])) {
        const answers = topAnswers([...team, hero]).filter(row => row.hero !== hero).slice(0, left);
        const impact = baseSum - sum(answers);
        raw.set(hero, {impact, answer: answers[0]?.hero});
        if (ours.includes(hero)) {
          totalTrust += confidence[hero];
          totalImpact += confidence[hero] * impact;
        }
      }

      const usual = totalTrust ? totalImpact / totalTrust : 0;
      const regulars = ours.filter(hero => count(map, hero) >= .02 * mapTotals[map]);
      const options = only || (!team.length && !foes.length && regulars.length >= 6 ? regulars : ours);
      return options.map(hero => {
        const row = score(hero, team, foes);
        const trust = confidence[hero];
        const {impact, answer} = raw.get(hero);
        const deny = baseline[0]?.hero === hero ? .5 * Math.max(0, baseline[0].score) : 0;
        const protects = team.filter(ally => matchup[hero][ally] * trust >= .03);
        const protection = protects.reduce((total, ally) => total + matchup[hero][ally] * trust, 0);
        return {...row, answer, deny, protects, score: row.score + deny + protection + trust * impact + (1 - trust) * usual};
      }).sort(byScore);
    }

    function bans(first, blocked, pool, foePool, slots, foeSlots, guessing = false) {
      const pass = !guessing && foeSlots ? bans(!first, blocked, foePool, pool, foeSlots, slots, true).rows : [];
      const probability = hero => {
        const index = pass.findIndex(row => row.hero === hero);
        return index < 0 ? 0 : index < foeSlots ? .75 : .25;
      };
      const available = free(blocked);
      const strength = available.map(hero => score(hero, [], [])).sort(byScore);
      let plans = [];
      if (first) {
        const opening = picks([], [], blocked, pool, foePool);
        const candidates = new Set([
          ...opening.slice(0, 6).map(row => row.hero),
          ...strength.filter(row => permitted(row.hero, pool)).slice(0, 10).map(row => row.hero),
        ]);
        const paths = [...candidates].map(hero => {
          const initial = opening.find(row => row.hero === hero) || picks([], [], blocked, pool, foePool, [hero])[0];
          const assumed = counters(hero, blocked).slice(0, Math.max(1, slots));
          const after = picks([], [], new Set([...blocked, ...assumed]), pool, foePool, [hero])[0];
          return {hero, score: initial.score, gain: Math.max(0, after.score - initial.score)};
        }).sort(byScore);
        let denied = 1;
        for (const row of paths) {
          const chance = probability(row.hero);
          row.score = denied * (1 - chance) * (row.gain + .001);
          denied *= chance;
        }
        plans = paths.sort(byScore).slice(0, 2).map(row => row.hero);
      }

      const threat = plans.length ? strength.find(row => !plans.includes(row.hero))?.hero : null;
      const rows = strength.filter(row => !plans.includes(row.hero)).map(row => {
        const targets = plans.map(hero => [hero, 2.25 * confidence[row.hero] * Math.max(0, matchup[row.hero][hero])]);
        const coverage = (targets[0]?.[1] || 0) + .6 * (targets[1]?.[1] || 0);
        let priority = plans.length ? .3 * row.score + coverage : row.score;
        if (row.hero === threat) priority = Math.max(priority, row.score);
        const overlap = probability(row.hero);
        return {...row, score: priority > 0 ? priority * (1 - overlap) : priority,
          targets: targets.filter(([, edge]) => edge > 0).map(([hero]) => hero), threat: row.hero === threat, overlap, coverage};
      }).filter(row => !plans.length || row.coverage > 0 || row.threat).sort(byScore).slice(0, 6);
      return {rows, plans};
    }

    function win(mine, enemy) {
      const certainty = hero => fitted[hero].reliability / (fitted[hero].reliability + 300);
      function teamScore(team) {
        return team.reduce((total, hero, index) => {
          const previous = team.slice(0, index);
          const synergies = previous.reduce((bonus, ally) => bonus + certainty(ally) * weight("s", ...[hero, ally].sort()), 0);
          return total + certainty(hero) * (fitted[hero].base + fitted[hero].map + synergies);
        }, 0);
      }
      const matchups = mine.reduce((total, hero) => total + enemy.reduce(
        (subtotal, foe) => subtotal + certainty(hero) * certainty(foe) * matchup[hero][foe], 0), 0);
      const game = 1 / (1 + Math.exp(-(teamScore(mine) - teamScore(enemy) + matchups)));
      return game * game * (3 - 2 * game);
    }

    return {picks, bans, win, counters, score};
  }

  return {onMap, count, heroes, mapTotals};
}
