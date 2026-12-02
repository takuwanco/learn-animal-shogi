export const files = 'ABC';
export const names = { LI: 'ライオン', KI: 'きりん', ZO: 'ぞう', HI: 'ひよこ', NI: 'にわとり' };
export const icons = { LI: '🦁', KI: '🦒', ZO: '🐘', HI: '🐤', NI: '🐔' };
export const handTypes = ['HI', 'ZO', 'KI'];
export const player = { '+': '先手', '-': '後手' };
export const other = turn => turn === '+' ? '-' : '+';
export const square = index => files[index % 3] + (Math.floor(index / 3) + 1);
export const indexOf = coordinate => (Number(coordinate[1]) - 1) * 3 + files.indexOf(coordinate[0]);

export function moveLabel(move, state) {
  const [, from, to, type] = splitMove(move);
  if (from === '00') return to + 'に' + names[type] + 'を打つ';
  const source = state.board[indexOf(from)].slice(1);
  return names[source] + ' ' + from + ' → ' + to + (source !== type ? '（成り）' : '');
}

export function splitMove(move) {
  return [move[0], move.slice(1, 3), move.slice(3, 5), move.slice(5, 7)];
}

// Replay a recorded move. Candidate moves come from the published analysis.
export function replay(state, move) {
  const [side, from, to, type] = splitMove(move);
  const hand = [...state.hand];
  const board = [...state.board];
  const handOffset = side === '+' ? 0 : 3;
  const target = indexOf(to);
  const captured = board[target].slice(1);
  if (from === '00') hand[handOffset + handTypes.indexOf(type)]--;
  else board[indexOf(from)] = '.';
  if (captured && captured !== 'LI') {
    hand[handOffset + handTypes.indexOf(captured === 'NI' ? 'HI' : captured)]++;
  }
  board[target] = side + type;
  return { board, hand, turn: other(side) };
}
