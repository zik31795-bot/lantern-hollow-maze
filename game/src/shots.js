'use strict';
/* Deterministic screenshot staging for Lantern Hollow.
   Each ?shot= scene drives the real game state (real maze, real rules,
   real counters) into a representative moment, then flags __shotReady. */

(function stageShot() {
  const params = new URLSearchParams(location.search);
  const shot = params.get('shot');
  if (!shot) return;

  const api = window.__game;
  const G = api.internals;
  const H = api.helpers;

  function exploreAlong(path, radiusCells) {
    for (const cell of path) {
      for (let y = cell[1] - radiusCells; y <= cell[1] + radiusCells; y += 1) {
        for (let x = cell[0] - radiusCells; x <= cell[0] + radiusCells; x += 1) {
          if (x < 0 || y < 0 || x >= G.cols || y >= G.rows) continue;
          const dx = x - cell[0];
          const dy = y - cell[1];
          if (dx * dx + dy * dy <= radiusCells * radiusCells + 1) {
            G.explored.add(x + ',' + y);
          }
        }
      }
    }
  }

  function walkRoute(fromCell, toCell) {
    const path = H.bfsPath(G.walls, G.cols, G.rows, fromCell[0], fromCell[1], toCell[0], toCell[1]);
    if (path) {
      exploreAlong(path, 1);
      for (let i = 0; i < path.length; i += 2) {
        const c = H.cellCenter(path[i][0], path[i][1]);
        G.trail.push({ x: c.x, y: c.y });
      }
    }
    return path;
  }

  function placePlayer(cell) {
    const c = H.cellCenter(cell[0], cell[1]);
    G.player.x = c.x;
    G.player.y = c.y;
    G.player.face = 1;
    H.markExplored();
    H.snapCamera();
  }

  function takeMoths(count) {
    let taken = 0;
    for (const moth of G.moths) {
      if (taken >= count) break;
      if (!moth.taken) {
        moth.taken = true;
        taken += 1;
      }
    }
    G.mothsCaught = taken;
    G.score += taken * 60;
  }

  function cellNear(target, backSteps) {
    const path = H.bfsPath(G.walls, G.cols, G.rows, 1, 1, target[0], target[1]);
    if (!path) return target;
    const idx = Math.max(0, path.length - 1 - backSteps);
    return path[idx];
  }

  try {
    api.start();
    G.banner = '';
    G.bannerT = 0;

    if (shot === 'cover') {
      // Mid-run: two keys found, map half inked, standing before the
      // still-sealed Dawn Gate with its beacon and seal pips in view.
      const keyA = G.keys[0];
      const keyB = G.keys[1];
      walkRoute([1, 1], [keyA.x, keyA.y]);
      walkRoute([keyA.x, keyA.y], [keyB.x, keyB.y]);
      walkRoute([keyB.x, keyB.y], [G.gate.x, G.gate.y]);
      H.collectKey(keyA);
      H.collectKey(keyB);
      takeMoths(4);
      G.time = 107;
      G.levelTime = 107;
      G.steps = 342;
      G.distance = 342 * 46 * 0.62;
      G.stamina = 0.72;
      const near = cellNear([G.gate.x, G.gate.y], 4);
      placePlayer(near);
      // Aim a click-path at the gate so the dotted route shows too.
      api.clickCell(G.gate.x, G.gate.y);
      G.banner = '';
      G.bannerT = 0;
    } else if (shot === 'key') {
      // The moment the third sun-key lifts and the gate unseals.
      const keyA = G.keys[0];
      const keyB = G.keys[1];
      const keyC = G.keys[2];
      walkRoute([1, 1], [keyA.x, keyA.y]);
      walkRoute([keyA.x, keyA.y], [keyB.x, keyB.y]);
      walkRoute([keyB.x, keyB.y], [keyC.x, keyC.y]);
      H.collectKey(keyA);
      H.collectKey(keyB);
      takeMoths(6);
      G.time = 163;
      G.levelTime = 163;
      G.steps = 521;
      G.distance = 521 * 46 * 0.62;
      placePlayer([keyC.x, keyC.y]);
      H.collectKey(keyC);
      // Keep the unsealed banner up for the shot.
      G.bannerT = 3.4;
    } else if (shot === 'gate') {
      // Approaching the open Dawn Gate, portal swirling, route dotted in.
      for (const key of G.keys) {
        walkRoute([1, 1], [key.x, key.y]);
      }
      walkRoute([1, 1], [G.gate.x, G.gate.y]);
      for (const key of G.keys) H.collectKey(key);
      takeMoths(8);
      G.time = 198;
      G.levelTime = 198;
      G.steps = 634;
      G.distance = 634 * 46 * 0.62;
      const near = cellNear([G.gate.x, G.gate.y], 4);
      placePlayer(near);
      api.clickCell(G.gate.x, G.gate.y);
      G.banner = '';
      G.bannerT = 0;
    } else if (shot === 'end') {
      // Victory: all three hollows cleared, stats on the dawn card.
      for (const key of G.keys) walkRoute([1, 1], [key.x, key.y]);
      walkRoute([1, 1], [G.gate.x, G.gate.y]);
      G.levelIndex = 2;
      G.mothsTotal = 39;
      G.mothsCaught = 31;
      for (const key of G.keys) key.taken = true;
      G.keysHeld = 3;
      G.gate.open = true;
      G.time = 512;
      G.levelTime = 201;
      G.steps = 1874;
      G.distance = 1874 * 46 * 0.62;
      G.stings = 2;
      G.score = 4860;
      G.finishedAt = 512;
      placePlayer(cellNear([G.gate.x, G.gate.y], 2));
      G.mode = 'victory';
      G.banner = '';
      G.bannerT = 0;
    } else {
      return;
    }

    G.staged = true;
    // Let a few frames render particles, portal and minimap, then flag ready.
    let frames = 0;
    function tick() {
      frames += 1;
      if (frames >= 14) {
        window.__shotReady = true;
        return;
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  } catch (err) {
    window.__shotError = String(err && err.stack ? err.stack : err);
  }
})();
