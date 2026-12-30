// Structure layers: how each cubiomes structure type is shown on the map.
// `icon` is a Material Symbols name, `shape` a MaterialShapes name, `maxBpp` the most blocks per
// pixel at which the layer still draws (denser structures need you to zoom in), `tile` the block
// size of one scan request.

export const STRUCTURE_TYPES = [
  { id: 5, key: 'village', name: 'Village', icon: 'cottage', shape: 'cookie6', color: '#c77d2b', dim: 0, maxBpp: 8, tile: 2048, on: true },
  { id: 1, key: 'desert_pyramid', name: 'Desert Pyramid', icon: 'change_history', shape: 'triangle', color: '#d4a63a', dim: 0, maxBpp: 8, tile: 2048, on: true },
  { id: 2, key: 'jungle_temple', name: 'Jungle Temple', icon: 'temple_buddhist', shape: 'pentagon', color: '#3e8f3a', dim: 0, maxBpp: 8, tile: 2048, on: true },
  { id: 3, key: 'swamp_hut', name: 'Witch Hut', icon: 'cabin', shape: 'ghostish', color: '#6a5a8c', dim: 0, maxBpp: 8, tile: 2048, on: true },
  { id: 4, key: 'igloo', name: 'Igloo', icon: 'ac_unit', shape: 'bun', color: '#5aa7c9', dim: 0, maxBpp: 4, tile: 2048, on: false },
  { id: 10, key: 'outpost', name: 'Pillager Outpost', icon: 'fort', shape: 'square', color: '#7a6a5a', dim: 0, maxBpp: 8, tile: 2048, on: true },
  { id: 9, key: 'mansion', name: 'Woodland Mansion', icon: 'castle', shape: 'gem', color: '#8b5a2b', dim: 0, maxBpp: 64, tile: 16384, on: true },
  { id: 8, key: 'monument', name: 'Ocean Monument', icon: 'water', shape: 'clover4', color: '#2f8fa0', dim: 0, maxBpp: 16, tile: 4096, on: true },
  { id: 13, key: 'ancient_city', name: 'Ancient City', icon: 'domain', shape: 'puffyDiamond', color: '#2b4a5a', dim: 0, maxBpp: 16, tile: 4096, on: true },
  { id: 24, key: 'trial_chambers', name: 'Trial Chambers', icon: 'swords', shape: 'cookie9', color: '#b0703a', dim: 0, maxBpp: 8, tile: 2048, on: true },
  { id: 23, key: 'trail_ruins', name: 'Trail Ruins', icon: 'history_edu', shape: 'arch', color: '#9a6a4a', dim: 0, maxBpp: 4, tile: 2048, on: false },
  { id: 11, key: 'ruined_portal', name: 'Ruined Portal', icon: 'door_front', shape: 'arch', color: '#7d3fb0', dim: 0, maxBpp: 4, tile: 2048, on: false },
  { id: 6, key: 'ocean_ruin', name: 'Ocean Ruin', icon: 'waves', shape: 'clamShell', color: '#3a7aa0', dim: 0, maxBpp: 2, tile: 1024, on: false },
  { id: 7, key: 'shipwreck', name: 'Shipwreck', icon: 'sailing', shape: 'semiCircle', color: '#6a4a2a', dim: 0, maxBpp: 2, tile: 1024, on: false },
  { id: 14, key: 'treasure', name: 'Buried Treasure', icon: 'diamond', shape: 'diamond', color: '#c9a227', dim: 0, maxBpp: 1, tile: 512, on: false },
  { id: 25, key: 'abandoned_camp', name: 'Abandoned Camp', icon: 'camping', shape: 'triangle', color: '#8a7a4a', dim: 0, maxBpp: 4, tile: 2048, on: false },
  { id: 18, key: 'fortress', name: 'Nether Fortress', icon: 'fort', shape: 'square', color: '#8a2a2a', dim: -1, maxBpp: 8, tile: 2048, on: true },
  { id: 19, key: 'bastion', name: 'Bastion Remnant', icon: 'shield', shape: 'pentagon', color: '#3a3a3a', dim: -1, maxBpp: 8, tile: 2048, on: true },
  { id: 12, key: 'ruined_portal_n', name: 'Ruined Portal', icon: 'door_front', shape: 'arch', color: '#7d3fb0', dim: -1, maxBpp: 4, tile: 2048, on: false },
  { id: 20, key: 'end_city', name: 'End City', icon: 'location_city', shape: 'cookie4', color: '#a46fb5', dim: 1, maxBpp: 16, tile: 4096, on: true },
];

export const SPECIAL = {
  spawn: { name: 'World spawn', icon: 'home_pin', shape: 'heart', color: '#e0457b' },
  stronghold: { name: 'Stronghold', icon: 'visibility', shape: 'sunny', color: '#3d7d5a' },
};

export const byId = new Map(STRUCTURE_TYPES.map((s) => [s.id, s]));
