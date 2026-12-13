/** Maximum-weight rectangular matching. Null edges are illegal; dummy columns allow unused rows. */
export function optimalAssignment(weights: (number | null)[][]): (number | null)[] {
  const rows = weights.length;
  if (!rows) return [];
  const columns = weights[0]!.length;
  if (weights.some((row) => row.length !== columns || row.some((value) => value !== null && !Number.isFinite(value)))) {
    throw new Error('Assignment requires a rectangular matrix of finite scores or null.');
  }
  const width = columns + rows;
  const u = Array<number>(rows + 1).fill(0);
  const v = Array<number>(width + 1).fill(0);
  const p = Array<number>(width + 1).fill(0);
  const way = Array<number>(width + 1).fill(0);
  const largest = Math.max(0, ...weights.flat().filter((value): value is number => value !== null).map(Math.abs));
  const illegal = (largest + 1) * (rows + 1);
  for (let i = 1; i <= rows; i++) {
    p[0] = i;
    let column = 0;
    const min = Array<number>(width + 1).fill(Infinity);
    const used = Array<boolean>(width + 1).fill(false);
    do {
      used[column] = true;
      const row = p[column]!;
      let delta = Infinity;
      let next = 0;
      for (let j = 1; j <= width; j++) {
        if (used[j]) continue;
        const score = j <= columns ? weights[row - 1]![j - 1] : 0;
        const cost = (score === null ? illegal : -score!) - u[row]! - v[j]!;
        if (cost < min[j]!) { min[j] = cost; way[j] = column; }
        if (min[j]! < delta) { delta = min[j]!; next = j; }
      }
      for (let j = 0; j <= width; j++) {
        if (used[j]) { u[p[j]!]! += delta; v[j]! -= delta; }
        else min[j]! -= delta;
      }
      column = next;
    } while (p[column] !== 0);
    do {
      const previous = way[column]!;
      p[column] = p[previous]!;
      column = previous;
    } while (column !== 0);
  }
  const result = Array<number | null>(rows).fill(null);
  for (let j = 1; j <= columns; j++) {
    if (p[j] && weights[p[j]! - 1]![j - 1] !== null && weights[p[j]! - 1]![j - 1]! >= 0) result[p[j]! - 1] = j - 1;
  }
  return result;
}
