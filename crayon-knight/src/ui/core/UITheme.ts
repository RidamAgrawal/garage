export const UITheme = {
  colors: {
    ink: 0x302319,
    parchment: 0xf1dfaf,
    wood: 0x55361f,
    gold: 0xffd34d,
    health: 0xd94b4b,
    muted: 0x77726b,
    white: 0xffffff,
  },
  rarity: {
    common: 0x8c9b79,
    rare: 0x4e91d9,
    epic: 0xe4a633,
    legendary: 0x9b63c7,
  },
  fonts: {
    pixel: "'Press Start 2P', monospace",
    body: "Rubik, sans-serif",
  },
  slices: { panel: 48, ribbon: 64, button: 64, bar: 64 },
  spacing: { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 },
} as const;
