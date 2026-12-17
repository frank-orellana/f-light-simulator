export const treeOptions = {
  tree_model: ['old', 'new'],
  tree_oak: ['O2', 'O1'],
  tree_pine: ['P1', 'P3'],
  tree_card: ['rect', 'fit', 'fold'],
  tree_lod: ['1', '0'],
  tree_range: ['35', '60', 'preset'],
} as const;

export function treeSelection() {
  const params = new URLSearchParams(location.search);
  function pick(key: keyof typeof treeOptions) {
    const choices: readonly string[] = treeOptions[key];
    return choices.find(v => v === params.get(key)) ?? choices[0];
  }
  return { model: pick('tree_model'), oak: pick('tree_oak'), pine: pick('tree_pine'),
    range: Number(pick('tree_range')) || undefined, shape: pick('tree_card') + pick('tree_lod') };
}
