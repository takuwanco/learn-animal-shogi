import { openAnalysis } from './analysis.mjs';
import { handTypes, icons, indexOf, moveLabel, names, player, replay, splitMove, square } from './model.mjs';

const byId = id => document.getElementById(id);
const sideMark = { '+': '▲ ', '-': '△ ' };
const markedPlayer = side => sideMark[side] + player[side];
const make = (tag, className, text) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
};
const current = () => history.at(-1)?.state;
let history = [];
let analysis;
let loading = false;
let loadError = '';
let timer;
let selectedSource;

// Board pieces are identified by their square, pieces in hand by their type.
function moveSource(move) {
  const from = move.slice(1, 3);
  return from === '00' ? move.slice(5) : from;
}

function focusSource(source) {
  const button = byId('explore').querySelector('[data-source="' + source + '"]');
  button?.focus({ preventScroll: true });
}

function chooseSource(source, keyboard) {
  if (loading) return;
  stop();
  byId('play').textContent = '自動再生';
  selectedSource = selectedSource === source ? undefined : source;
  const state = current();
  renderBoard(state);
  updateControls();
  if (keyboard && selectedSource) {
    const board = byId('board');
    (board.querySelector('.destination:not([aria-disabled="true"])') ?? board.querySelector('.destination'))?.focus();
  } else focusSource(source);
  if (selectedSource) {
    const count = state.options.filter(({ move }) => moveSource(move) === source).length;
    byId('status').textContent = count + 'か所に指せます。 ' + byId('board-note').textContent;
  } else byId('status').textContent = '駒の選択を解除しました。';
}

function enableSource(button, source) {
  button.type = 'button';
  button.dataset.source = source;
  button.setAttribute('aria-pressed', String(selectedSource === source));
  button.addEventListener('click', event => chooseSource(source, event.detail === 0));
}

function outcome(state, distance = state.remaining) {
  if (!state.winner) return '引き分け';
  const result = markedPlayer(state.winner) + '勝ち';
  return distance === 0 ? result : result + '・' + distance + '手';
}

function renderHand(id, side, state, sources) {
  const panel = byId(id);
  panel.replaceChildren(make('strong', '', markedPlayer(side) + 'の持ち駒'));
  const offset = side === '+' ? 0 : 3;
  for (const [index, type] of handTypes.entries()) {
    const amount = state.hand[offset + index];
    if (!amount) continue;
    const selectable = state.turn === side && sources.has(type);
    const tile = make(selectable ? 'button' : 'span', 'hand-piece ' + (side === '-' ? 'gote' : 'sente'));
    const label = player[side] + 'の持ち駒 ' + names[type] + ' ' + amount + '枚';
    tile.setAttribute('aria-label', label);
    tile.title = label;
    if (selectable) enableSource(tile, type);
    else tile.setAttribute('role', 'img');
    const icon = make('span', 'hand-face', icons[type]);
    const count = make('span', 'hand-count', String(amount));
    icon.setAttribute('aria-hidden', 'true');
    count.setAttribute('aria-hidden', 'true');
    tile.append(icon, count);
    panel.append(tile);
  }
  if (panel.children.length === 1) panel.append(make('span', '', 'なし'));
}

function renderBoard(state) {
  const last = history.at(-1).move;
  const candidates = [...state.options, ...(state.excluded ?? [])];
  const sources = new Set(candidates.map(({ move }) => moveSource(move)));
  const destinations = new Map(candidates
    .filter(({ move }) => moveSource(move) === selectedSource)
    .map(option => [option.move.slice(3, 5), option]));
  byId('board').replaceChildren(...state.board.map((piece, i) => {
    const coordinate = square(i);
    const source = sources.has(coordinate);
    const option = destinations.get(coordinate);
    const cell = make(source || option ? 'button' : 'div', 'square');
    if (last?.slice(1, 3) === coordinate) cell.classList.add('last-from');
    if (last?.slice(3, 5) === coordinate) cell.classList.add('last-to');
    const side = piece[0];
    const type = piece.slice(1);
    const readable = piece === '.' ? '空き' : player[side] + 'の' + names[type];
    if (option) {
      cell.type = 'button';
      cell.classList.add('destination');
      const label = moveLabel(option.move, state);
      if (option.reason) {
        cell.classList.add('blocked');
        cell.setAttribute('aria-disabled', 'true');
        cell.setAttribute('aria-label', label + '。' + option.reason + 'のため選択できません');
        cell.title = option.reason;
      } else {
        cell.setAttribute('aria-label', label);
        cell.addEventListener('click', async () => {
          if (await go(option)) {
            const nextSource = byId('explore').querySelector('[data-source]');
            (nextSource ?? byId('back')).focus({ preventScroll: true });
          }
        });
      }
    } else {
      cell.setAttribute('aria-label', coordinate + ' ' + readable);
      if (source) enableSource(cell, coordinate);
      else cell.setAttribute('role', 'img');
    }
    if (piece !== '.') {
      const tile = make('span', 'piece ' + (side === '-' ? 'gote' : 'sente'));
      tile.setAttribute('aria-hidden', 'true');
      tile.append(make('span', 'piece-face', icons[type]), make('span', 'piece-name', names[type]));
      cell.append(tile);
    }
    return cell;
  }));
  renderHand('back-hand', '-', state, sources);
  renderHand('front-hand', '+', state, sources);
}

async function go(option, keepPlaying = false) {
  if (loading || !option || option.reason) return false;
  if (!keepPlaying) stop();
  const state = current();
  loading = true;
  loadError = '';
  updateControls();
  try {
    const after = replay(state, option.move);
    const next = option.remaining === 0
      ? { ...after, winner: option.winner, remaining: 0, options: [] }
      : await analysis.inspect(after);
    selectedSource = undefined;
    history.push({ state: next, move: option.move });
    return true;
  } catch (error) {
    console.error(error);
    stop();
    loadError = '解析データを読み込めませんでした。もう一度手を選んでください。';
    return false;
  } finally {
    loading = false;
    render();
    if (current() !== state) byId('board').querySelector('.last-to')?.classList.add('move-arrived');
  }
}

function jump(ply) {
  if (loading) return;
  stop();
  loadError = '';
  selectedSource = undefined;
  history = history.slice(0, ply + 1);
  render();
}

function bestOption() {
  const state = current();
  return state?.finish ?? state?.options.find(option => option.move === state.best);
}

function stop() {
  clearInterval(timer);
  timer = undefined;
}

function updateControls() {
  const state = current();
  const canRewind = history.length > 1;
  const notice = loadError || (state?.finish ? 'どの手でも相手に次の一手で負けます。' : '');
  byId('board-note').textContent = notice;
  byId('moves-loading').hidden = !loading;
  byId('moves-table').setAttribute('aria-busy', String(loading));
  byId('retry-data').hidden = loading || Boolean(state) || !loadError;
  byId('back').disabled = loading || !canRewind;
  byId('reset').disabled = loading || !canRewind;
  byId('best').disabled = loading || !state?.best;
  byId('best').textContent = state?.finish ? '決着手順へ' : '最善手で進む';
  byId('play').disabled = !timer && (loading || !state?.best);
  byId('play').textContent = timer ? '一時停止' : '自動再生';
  byId('status').textContent = [byId('step-label').textContent, byId('turn-label').textContent,
    state ? outcome(state) : '', loading ? '候補手の評価を読み込み中…' : notice].filter(Boolean).join(' ');
}

function render() {
  const state = current();
  if (!state) {
    updateControls();
    return;
  }
  const step = history.length - 1;
  const finished = state.remaining === 0;
  if (!state.best && timer) stop();
  byId('step-label').textContent = step ? step + '手目' : '初期局面';
  byId('turn-label').textContent = finished ? '終局' : markedPlayer(state.turn) + '番';
  renderBoard(state);
  byId('move-hint').textContent = finished ? '一手戻って、別の手を試せます。' : '';

  renderCandidates(state);
  renderHistory(step);
  updateControls();
}

function describeMove(move, state) {
  const [side, from, to, type] = splitMove(move);
  if (from === '00') return { side, piece: names[type], notation: to + ' 打' };
  const source = state.board[indexOf(from)].slice(1);
  return { side, piece: names[source], notation: from + ' → ' + to + (source === type ? '' : ' 成') };
}

function renderCandidates(state) {
  byId('moves').replaceChildren(...[...state.options, ...(state.excluded ?? [])].map(option => {
    const { piece, notation } = describeMove(option.move, state);
    const row = make('tr', option.move === state.best ? 'best' : '');
    const action = make('td');
    const button = make('button', '', notation);
    button.type = 'button';
    action.append(button);
    const distance = option.remaining == null ? null : option.remaining + 1;
    const evaluation = option.reason ? '× ' + option.reason : outcome(option, distance);
    button.setAttribute('aria-label', moveLabel(option.move, state) + ' ' + evaluation);
    if (option.reason) {
      row.classList.add('blocked');
      button.setAttribute('aria-disabled', 'true');
    } else {
      row.addEventListener('click', async () => {
        if (await go(option)) (byId('best').disabled ? byId('back') : byId('best')).focus({ preventScroll: true });
      });
    }
    row.append(make('td', '', piece), action, make('td', option.reason ? 'move-reason' : 'move-eval', evaluation));
    return row;
  }));
  byId('moves-scroll').scrollTop = 0;
}

function renderHistory(step) {
  const log = byId('history');
  log.replaceChildren(...history.slice(1).map(({ move }, i) => {
    const ply = i + 1;
    const row = make('tr');
    const number = make('td');
    const button = make('button', '', String(ply));
    button.type = 'button';
    if (ply === step) button.setAttribute('aria-current', 'step');
    row.addEventListener('click', () => {
      jump(ply);
      log.lastElementChild.querySelector('button').focus({ preventScroll: true });
    });
    number.append(button);

    const previous = history[i].state;
    const { side, piece, notation } = describeMove(move, previous);
    button.setAttribute('aria-label', ply + '手目 ' + player[side] + ' ' + moveLabel(move, previous));
    row.append(number, make('td', '', sideMark[side] + piece), make('td', '', notation));
    return row;
  }));
  const scroll = byId('history-scroll');
  scroll.scrollTop = scroll.scrollHeight;
}

async function initialize() {
  loading = true;
  loadError = '';
  render();
  try {
    analysis = await openAnalysis();
    history = [{ state: await analysis.inspect(analysis.initial) }];
  } catch (error) {
    console.error(error);
    loadError = '解析データを読み込めませんでした。';
  } finally {
    loading = false;
    render();
  }
}

byId('retry-data').addEventListener('click', initialize);
byId('reset').addEventListener('click', () => jump(0));
byId('back').addEventListener('click', () => jump(history.length - 2));
byId('best').addEventListener('click', () => go(bestOption()));
document.querySelector('.board-panel').addEventListener('keydown', event => {
  if (event.key === 'Escape' && selectedSource) chooseSource(selectedSource, true);
});
byId('play').addEventListener('click', () => {
  if (timer) stop();
  else {
    selectedSource = undefined;
    timer = setInterval(() => go(bestOption(), true), 620);
  }
  render();
});

initialize();
