// View geometry only: never reads or writes a DBML file.
export const CARD_WIDTH = 230;
const GAP = 55;
const ORIGIN = 24;
export const LARGE_SCHEMA = 16;

export function packCards(cards, viewportWidth, viewportHeight, cardWidth = CARD_WIDTH) {
  if (!cards.length) return new Map();
  const wOf = card => Math.max(1, Number.isFinite(card.width) ? card.width : cardWidth);
  if (cards.length >= LARGE_SCHEMA) {
    // First balance by height, then position columns with the widest card in each.
    let best, bestScore = -Infinity;
    const vw = Math.max(1, viewportWidth - 50), vh = Math.max(1, viewportHeight - 50);
    for (let columns = 4; columns <= Math.min(cards.length, 24); columns++) {
      const levels = Array(columns).fill(ORIGIN);
      const widths = Array(columns).fill(1);
      const assignments = [];
      for (const card of cards) {
        const column = levels.indexOf(Math.min(...levels));
        assignments.push([card.id, column, levels[column]]);
        levels[column] += Math.max(1,card.height) + GAP;
        widths[column] = Math.max(widths[column],wOf(card));
      }
      const offsets = [];
      let right = ORIGIN;
      for (const width of widths) { offsets.push(right); right += width + GAP; }
      const width = right - GAP - ORIGIN;
      const height = Math.max(...levels) - GAP - ORIGIN;
      const score = Math.min(vw/width,vh/Math.max(1,height));
      if (score > bestScore) {
        bestScore=score;
        best=new Map(assignments.map(([id,col,y])=>[id,{x:offsets[col],y}]));
      }
    }
    return best;
  }
  const columns = viewportWidth >= 900 ? 3 : 2;
  const widths = Array(columns).fill(1);
  cards.forEach((card,i) => { widths[i % columns] = Math.max(widths[i % columns],wOf(card)); });
  const offsets = [];
  let right = ORIGIN;
  for (const width of widths) { offsets.push(right); right += width + GAP; }
  let y = ORIGIN;
  const result = new Map();
  for (let i = 0; i < cards.length; i += columns) {
    const row = cards.slice(i, i + columns);
    row.forEach((card, col) => result.set(card.id, {x:offsets[col], y}));
    y += Math.max(1, ...row.map(c => c.height)) + GAP;
  }
  return result;
}

export function relatedOrder(cards, links) {
  const positions = new Map(cards.map((c,i) => [c.id,i]));
  const adjacency = new Map(cards.map(c => [c.id,new Set()]));
  for (const link of links) {
    const [a,b] = link.endpoints.map(endpoint => endpoint.table);
    if (a !== b && adjacency.has(a) && adjacency.has(b)) {
      adjacency.get(a).add(b); adjacency.get(b).add(a);
    }
  }
  const cmp = (a,b) => (adjacency.get(b).size - adjacency.get(a).size) || (positions.get(a) - positions.get(b));
  const visited = new Set();
  const sequence = [];
  for (const id of [...adjacency.keys()].sort(cmp)) {
    if (visited.has(id)) continue;
    const queue = [id];
    visited.add(id);
    for (let i=0;i<queue.length;i++) {
      const cur=queue[i];
      sequence.push(cards[positions.get(cur)]);
      for (const neighbor of [...adjacency.get(cur)].sort(cmp)) {
        if (visited.has(neighbor)) continue;
        visited.add(neighbor); queue.push(neighbor);
      }
    }
  }
  return sequence;
}
