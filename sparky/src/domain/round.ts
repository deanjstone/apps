/**
 * Whole units for `values` that add up to `target`: each value takes its floor, then the
 * units left over go to the largest remainders. So what is shown adds up to the total.
 */
export const largestRemainder = (values: number[], target: number): number[] => {
  const floors = values.map((value) => Math.floor(value));
  let leftover = target - floors.reduce((sum, value) => sum + value, 0);
  const order = values
    .map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const { index } of order) {
    if (leftover <= 0) break;
    floors[index] = floors[index]! + 1;
    leftover -= 1;
  }
  return floors;
};
