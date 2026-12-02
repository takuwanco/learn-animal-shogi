import { other, replay } from './model.mjs';
import { readPrunedDistance } from './positions/reader.mjs';
import { javascriptEngine } from './javascript-engine.mjs';

const root = new URL('./positions/', import.meta.url);
const cacheLimit = 64;

export async function openAnalysis(request = fetch) {
  async function get(name) {
    const response = await request(new URL(name, root));
    if (!response.ok) throw new Error('解析データを取得できませんでした。');
    return response;
  }
  const manifest = await get('table.json').then(response => response.json());
  const { movesAt, positionIndex } = javascriptEngine;
  const chunkSize = 2 ** manifest.chunkShift;
  const wordsPerChunk = chunkSize / 32;
  const ranksPerChunk = chunkSize / 512;
  const cache = new Map();

  async function readChunk(id) {
    const response = await get(id + '.bin');
    const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
    const bytes = await new Response(stream).arrayBuffer();
    return {
      present: new Uint32Array(bytes, 0, wordsPerChunk),
      rank: new Uint32Array(bytes, wordsPerChunk * 4, ranksPerChunk),
      distances: new Uint8Array(bytes, (wordsPerChunk + ranksPerChunk) * 4),
    };
  }

  async function distanceAt(index) {
    if (index === undefined) return undefined;
    const id = index >>> manifest.chunkShift;
    if (!manifest.available[id]) return undefined;
    let load = cache.get(id);
    cache.delete(id);
    if (!load) {
      load = readChunk(id).catch(error => {
        if (cache.get(id) === load) cache.delete(id);
        throw error;
      });
    }
    cache.set(id, load);
    if (cache.size > cacheLimit) cache.delete(cache.keys().next().value);
    const { present, rank, distances } = await load;
    return readPrunedDistance(index % chunkSize, present, rank, distances);
  }

  async function inspect(state) {
    const moves = movesAt(state).sort(byMove);
    const excluded = moves.filter(({ kind }) => kind === 1 || kind === 2)
      .map(({ move, kind }) => ({ move, reason: kind === 1 ? '王手放置' : 'トライ放置' }));
    const skipped = {
      capture: moves.filter(move => move.kind === 1).length,
      try: moves.filter(move => move.kind === 2).length,
    };
    const winsNow = moves.filter(move => move.kind === 3);
    if (winsNow.length) {
      const options = winsNow.map(({ move }) => ({ move, winner: state.turn, remaining: 0 }));
      return { ...state, winner: state.turn, remaining: 1, options, best: options[0].move, excluded, skipped };
    }
    const options = await Promise.all(moves.filter(move => move.kind === 0).map(async ({ move }) => {
      const after = replay(state, move);
      const index = positionIndex(after);
      let distance = await distanceAt(index);
      if (distance === undefined) {
        const replies = movesAt(after);
        if (!replies.length || !replies.every(reply => reply.kind === 1 || reply.kind === 2)) {
          throw new Error('この局面の評価が配列に見つかりません。');
        }
        distance = 2;
      }
      const winner = distance === 0 ? null : distance % 2 ? after.turn : state.turn;
      return { move, winner, remaining: distance || null };
    }));
    options.sort((a, b) => score(b, state.turn) - score(a, state.turn));
    if (!options.length) {
      if (!moves.length) throw new Error('候補手が見つかりません。');
      const finish = { move: moves[0].move, winner: other(state.turn), remaining: 1 };
      return { ...state, winner: finish.winner, remaining: 2, options, best: finish.move, finish, excluded, skipped };
    }
    const best = options[0];
    return {
      ...state, options, excluded, skipped, best: best.move, winner: best.winner,
      remaining: best.remaining === null ? null : best.remaining + 1,
    };
  }
  return {
    initial: manifest.initial, inspect,
    readDistance: state => distanceAt(positionIndex(state)),
  };
}

function byMove(a, b) {
  return a.move < b.move ? -1 : a.move > b.move ? 1 : 0;
}

function score({ winner, remaining }, turn) {
  if (!winner) return 0;
  return winner === turn ? 256 - remaining : remaining - 256;
}
