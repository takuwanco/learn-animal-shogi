// Position ranking and move classification translated from Robert Clausecker's
// dobutsu under BSD-2-Clause. See positions/clausecker-LICENSE.txt.
import { handTypes, other, replay, square } from './model.mjs';

const lionPairs = [
  [-1,-1,0,1,2,3,4,5,6],
  [-1,-1,-1,-1,7,8,-1,9,10],
  [],
  [-1,-1,11,-1,-1,12,13,14,15],
  [-1,-1,-1,-1,-1,-1,-1,16,17],
  [],
  [-1,-1,18,-1,-1,19,-1,-1,20],
  [],
];
const pairCount = n => n * (n - 1) / 2;
const cohorts = [];
let ownershipSpan = 0;
// Enumerate the same material groups and in the same order as the C encoder.
for (let promotion = 0; promotion < 4; promotion++) {
  for (let elephants = 0; elephants < 3; elephants++) {
    for (let giraffes = 0; giraffes < 3; giraffes++) {
      for (let chicks = 0; chicks < 3; chicks++) {
        if ((promotion & 1) && !chicks || (promotion & 2) && chicks < 2) continue;
        let free = 10;
        let size = 1;
        for (const count of [chicks, giraffes, elephants]) {
          if (count) size *= count === 2 ? pairCount(free) : free;
          free -= count;
        }
        cohorts[chicks + 3 * giraffes + 9 * elephants + 27 * promotion] = { offset: ownershipSpan, size };
        ownershipSpan += 21 * size;
      }
    }
  }
}

const reflected = square => square + 2 - 2 * (square % 3);

function rankPlacement(groups, mine, theirs, mirror) {
  const orient = pos => mirror && pos !== 12 ? reflected(pos) : pos;
  mine = orient(mine);
  theirs = orient(theirs);
  const lion = lionPairs[mine]?.[theirs - 3] ?? -1;
  if (lion < 0) return undefined;

  const squares = Array.from({ length: 12 }, (_, i) => i);
  const indices = squares.slice();
  let free = 12;
  function remove(index) {
    const last = squares[--free];
    squares[index] = last;
    indices[last] = index;
  }
  remove(Math.max(mine, theirs));
  remove(Math.min(mine, theirs));

  let ownership = 0;
  let material = 0;
  let promotion = 0;
  let placement = 0;
  for (const [group, [a, b]] of groups.entries()) {
    const indexOf = item => item.pos === 12 ? -1 : indices[orient(item.pos)];
    let first = a, second = b;
    let high = indexOf(first), low = indexOf(second);
    if (high < low || (high === -1 && low === -1 && !first.opponent && second.opponent)) {
      [first, second] = [second, first];
      [high, low] = [low, high];
    }
    ownership |= (Number(first.opponent) + 2 * Number(second.opponent)) << (2 * group);
    if (!group) promotion = Number(first.promoted) + 2 * Number(second.promoted);
    const count = Number(high >= 0) + Number(low >= 0);
    material += count * (3 ** group);
    if (count === 2) {
      placement = placement * pairCount(free) + pairCount(high) + low;
      remove(high);
      remove(low);
    } else if (count === 1) {
      placement = placement * free + high;
      remove(high);
    }
  }
  const cohort = cohorts[material + 27 * promotion];
  return ownership * ownershipSpan + cohort.offset + lion * cohort.size + placement;
}

function positionIndex(state) {
  const groups = [[], [], []];
  const groupOf = { HI: 0, NI: 0, KI: 1, ZO: 2 };
  let mine, theirs;
  for (const [i, piece] of state.board.entries()) {
    if (piece === '.') continue;
    const type = piece.slice(1);
    const pos = state.turn === '+' ? 11 - i : i;
    const opponent = piece[0] !== state.turn;
    if (type === 'LI') {
      if (opponent) theirs = pos;
      else mine = pos;
    } else groups[groupOf[type]].push({ pos, opponent, promoted: type === 'NI' });
  }
  if (mine === undefined || theirs === undefined || mine >= 9 || theirs < 3) return undefined;
  for (const [i, count] of state.hand.entries()) {
    const owner = i < 3 ? '+' : '-';
    const group = groups[groupOf[handTypes[i % 3]]];
    for (let j = 0; j < count; j++) group.push({ pos: 12, opponent: owner !== state.turn, promoted: false });
  }
  if (mine % 3 === 1 && theirs % 3 === 1) {
    const first = rankPlacement(groups, mine, theirs, false);
    const second = rankPlacement(groups, mine, theirs, true);
    return first === undefined ? second : second === undefined ? first : Math.min(first, second);
  }
  const mirror = mine % 3 === 2 || (mine % 3 === 1 && theirs % 3 === 0);
  return rankPlacement(groups, mine, theirs, mirror);
}

const diagonals = [[-1,-1], [1,-1], [-1,1], [1,1]];
const straight = [[0,-1], [-1,0], [1,0], [0,1]];
const directions = { HI: [[0,-1]], KI: straight, ZO: diagonals, NI: [...straight, [-1,-1], [1,-1]], LI: [...straight, ...diagonals] };
const coords = Array.from({ length: 12 }, (_, i) => square(i));
const attacks = {};
for (const side of ['+', '-']) {
  for (const [type, offsets] of Object.entries(directions)) {
    attacks[side + type] = coords.map((_, from) => {
      const bits = offsets.map(([dx, dy]) => [from % 3 + dx, Math.floor(from / 3) + dy * (side === '+' ? 1 : -1)])
        .filter(([x, y]) => x >= 0 && x < 3 && y >= 0 && y < 4);
      const targets = bits.map(([x, y]) => 3 * y + x);
      return { targets, mask: targets.reduce((mask, target) => mask | (1 << target), 0) };
    });
  }
}

const goalRank = side => side === '+' ? 0 : 3;
const onGoal = (to, side) => Math.floor(to / 3) === goalRank(side);

function canCapture(state) {
  const target = state.board.indexOf(other(state.turn) + 'LI');
  return target >= 0 && state.board.some((piece, from) => piece[0] === state.turn && (attacks[piece][from].mask & (1 << target)));
}

function canTry(state) {
  const lion = state.turn + 'LI';
  const from = state.board.indexOf(lion);
  if (from < 0) return false;
  return attacks[lion][from].targets.some(to =>
    onGoal(to, state.turn) && state.board[to][0] !== state.turn
      && !canCapture(replay(state, state.turn + coords[from] + coords[to] + 'LI')),
  );
}

function movesAt(state) {
  const side = state.turn;
  const opposingLion = other(side) + 'LI';
  const opposingSquare = state.board.indexOf(opposingLion);
  if (opposingSquare < 0 || !state.board.includes(side + 'LI')) return [];
  const forcedCapture = canCapture(state);
  const moves = [];
  function include(from, to, type) {
    if (forcedCapture && to !== opposingSquare) return;
    const promoted = from !== '00' && type === 'HI' && onGoal(to, side) ? 'NI' : type;
    const move = side + from + coords[to] + promoted;
    if (to === opposingSquare) {
      moves.push({ move, kind: 3 });
      return;
    }
    const after = replay(state, move);
    const capture = canCapture(after);
    const kind = type === 'LI' && onGoal(to, side) && !capture ? 3 : capture ? 1 : canTry(after) ? 2 : 0;
    moves.push({ move, kind });
  }
  for (const [from, piece] of state.board.entries()) {
    if (piece[0] !== side) continue;
    for (const to of attacks[piece][from].targets) {
      if (state.board[to][0] !== side) include(coords[from], to, piece.slice(1));
    }
  }
  if (!forcedCapture) {
    const offset = side === '+' ? 0 : 3;
    for (const [i, type] of handTypes.entries()) {
      if (!state.hand[offset + i]) continue;
      for (const [to, piece] of state.board.entries()) if (piece === '.') include('00', to, type);
    }
  }
  return moves;
}

export const javascriptEngine = { positionIndex, movesAt };
