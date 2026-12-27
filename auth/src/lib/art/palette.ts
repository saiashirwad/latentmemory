// Shared by every sprite. Ramps run dark to light, and shift hue as they do: shadows lean plum, lights lean gold.
// Light comes from the upper left. Outlines use the darkest step of the material's own ramp, never black.
export type Ctx = CanvasRenderingContext2D
export type Point = { x: number; y: number }
type Ramp = readonly [string, string, string, string, string]
type Ramps = Record<
  | 'skin'
  | 'hair'
  | 'coat'
  | 'trousers'
  | 'shoe'
  | 'leaf'
  | 'grass'
  | 'bark'
  | 'wood'
  | 'roof'
  | 'wallpaper'
  | 'trim'
  | 'iron'
  | 'soil'
  | 'path'
  | 'lamp'
  | 'bird'
  | 'breast'
  | 'rose'
  | 'gold'
  | 'cream'
  | 'hills'
  | 'sky',
  Ramp
>
export const palettes = {
  day: {
    skin: ['#8a4638', '#bd6f50', '#dd9670', '#f0b48a', '#fbd3a8'],
    hair: ['#2a1420', '#43202a', '#613134', '#86483d', '#b06a4c'],
    coat: ['#17383f', '#1f5558', '#2d7a78', '#48a093', '#7fc7ad'],
    trousers: ['#231c3a', '#342a50', '#483c69', '#625484', '#8373a0'],
    shoe: ['#6e4a4c', '#a87f6d', '#d8b596', '#f3dcbc', '#fff4dc'],
    leaf: ['#3c4a2c', '#5a6c34', '#7f8f3f', '#a5ad4e', '#cfcb6c'],
    grass: ['#46562f', '#667637', '#8a9a45', '#adb655', '#d3d274'],
    bark: ['#43242a', '#633634', '#87503f', '#ab704f', '#cc9465'],
    wood: ['#4c2529', '#713a34', '#985640', '#bd7a50', '#dea46c'],
    roof: ['#5c2230', '#863239', '#b04a40', '#cf6a4c', '#e8925f'],
    wallpaper: ['#40375c', '#574c77', '#6d608d', '#8375a2', '#9c8db6'],
    trim: ['#8d6257', '#bb8d73', '#dcb692', '#f1d8b2', '#fff0d2'],
    iron: ['#2b1c2c', '#43303f', '#5f4853', '#82676b', '#ab8d86'],
    soil: ['#381b24', '#4a2529', '#5f3430', '#7a4839', '#996347'],
    path: ['#9a6650', '#bf8a63', '#dcae7b', '#eecb97', '#fbe3b6'],
    lamp: ['#a87d5c', '#d6ad78', '#f2d49a', '#fdeabd', '#fffbe6'],
    bird: ['#1f2c4c', '#304a72', '#476d97', '#6d98b8', '#a5c7d3'],
    breast: ['#8c3439', '#bf4f43', '#e2744f', '#f39c69', '#fcc693'],
    rose: ['#7f2b41', '#b1414f', '#dc625f', '#f18f7c', '#fcc0a4'],
    gold: ['#8f5526', '#c27c2d', '#e8a640', '#f8cb62', '#fdeb9d'],
    cream: ['#a37f73', '#ccab94', '#e8d0b2', '#f8e8cb', '#fffaea'],
    hills: ['#c4875f', '#d49c6c', '#e2ae7c', '#edbd8c', '#f5cb9c'],
    sky: ['#ee9f86', '#f3b190', '#f7c39c', '#fbd5ab', '#fee6c2'],
  },
  night: {
    skin: ['#6b3b58', '#a4637a', '#d08f8e', '#ebb3a3', '#fbd6ba'],
    hair: ['#1b1233', '#33234f', '#51386d', '#735290', '#9a78b3'],
    coat: ['#143a58', '#22607f', '#3b8fa3', '#63bdc2', '#a3e6da'],
    trousers: ['#262052', '#403a7c', '#5f58a2', '#8480c4', '#aeabe0'],
    shoe: ['#534a80', '#8379ac', '#b1a7d2', '#d8cfee', '#f6efff'],
    leaf: ['#18264a', '#233a62', '#33547c', '#4a7294', '#7097ad'],
    grass: ['#1a2b4f', '#264369', '#386083', '#50809b', '#79a5b2'],
    bark: ['#1a1639', '#2a224e', '#3e3267', '#574782', '#76629f'],
    wood: ['#251a42', '#3c2957', '#573c6d', '#775485', '#9b749f'],
    roof: ['#2a1c4c', '#402863', '#5a387a', '#785092', '#9b72ac'],
    wallpaper: ['#4a2747', '#683752', '#83495d', '#9d5f69', '#b97b79'],
    trim: ['#70455f', '#a06a6d', '#c9927b', '#e6b98e', '#fae0b0'],
    iron: ['#0f0c26', '#1c1839', '#2d2750', '#463e6e', '#6a6194'],
    soil: ['#100d29', '#181435', '#221d45', '#302a5a', '#443c74'],
    path: ['#2c2c5c', '#3e4175', '#555b90', '#7078a9', '#929bc3'],
    lamp: ['#a5715b', '#d9a066', '#f7cb7e', '#ffe5a6', '#fffbe0'],
    bird: ['#25366c', '#3f5c9b', '#6386c4', '#93b3e2', '#cadff6'],
    breast: ['#69406e', '#9c5b84', '#ca7f9a', '#e7a7b1', '#f9d0cc'],
    rose: ['#542c68', '#813f82', '#b05f9f', '#d58bbd', '#f2bfda'],
    gold: ['#6e4a63', '#a9756a', '#dba872', '#f5d088', '#fff0b8'],
    cream: ['#67609c', '#928bc2', '#bab4e0', '#dcd8f4', '#f8f5ff'],
    hills: ['#29245a', '#322c69', '#3c3578', '#463e87', '#514896'],
    sky: ['#17153a', '#201d4c', '#2c275f', '#3b3274', '#4f4189'],
  },
} as const satisfies Record<'day' | 'night', Ramps>
export type Theme = keyof typeof palettes
export type Colors = Ramps

/** Paint hand-placed rows. `keys` maps each character to a color; `.` is clear. */
export function sprite(
  q: Ctx,
  rows: readonly string[],
  x: number,
  y: number,
  keys: Readonly<Record<string, string>>,
  flip = false,
) {
  x = Math.round(x)
  y = Math.round(y)
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const color = keys[row[i]!]
      if (!color) continue
      q.fillStyle = color
      q.fillRect(x + (flip ? row.length - 1 - i : i), y + j, 1, 1)
    }
  })
}
