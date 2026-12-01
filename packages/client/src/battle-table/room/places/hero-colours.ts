/**
 * Each hero's own colours, for their deck box on the hero shelf (`hero-shelf.ts`): about three, taken from the
 * character's costume, in the order the box's gradient runs (Adam, 2026-12-01: Iron Man red, yellow and grey; Black
 * Panther black and white; Spider-Man red, blue and black). The first is the hero's main colour (the lid's top, the
 * spine's strip). Keyed by the identity card's code, as `hero-catalogue.ts` is; `hero-colours.test.ts` fails on a
 * hero without colours.
 */
export const HERO_COLOURS: Readonly<Record<string, readonly [number, number, number]>> = {
  "01001a": [0xd01c2c, 0x1f4fb0, 0x14141a], // Spider-Man
  "01010a": [0xc4232b, 0x1b3f8f, 0xf2c230], // Captain Marvel
  "01019a": [0x3f9b3a, 0x6b3fa0, 0xe8e8e8], // She-Hulk
  "01029a": [0xb3121b, 0xf2b632, 0x8a8f96], // Iron Man
  "01040a": [0x121214, 0x8d8f98, 0xf2f2f2], // Black Panther
  "03001a": [0x1d3f8f, 0xd01c2c, 0xf2f2f2], // Captain America
  "04001a": [0x5b2c83, 0x1a1a1e, 0x9b6fc4], // Hawkeye
  "04031a": [0xd01c2c, 0xf2c230, 0x141414], // Spider-Woman
  "05001a": [0xd01c2c, 0x1f4fb0, 0xf2c230], // Ms. Marvel
  "06001a": [0xb3121b, 0xa9b0b8, 0x2a4d8f], // Thor
  "08001a": [0x141414, 0xd01c2c, 0x6b6e73], // Black Widow
  "09001a": [0x1e3a8a, 0xa3161c, 0xe0a526], // Doctor Strange
  "10001a": [0x3f9b3a, 0x5b2c83, 0x1e5a22], // Hulk
  "12001a": [0xd01c2c, 0x141414, 0x9aa0a8], // Ant-Man
  "13001a": [0xf2c230, 0x141414, 0xc8102e], // Wasp
  "14001a": [0x2f74c0, 0xc0c6cc, 0xf2f2f2], // Quicksilver
  "15001a": [0xa01c3c, 0xe03050, 0x1a0a10], // Scarlet Witch
  "16001a": [0x6b4a2b, 0x5c8a3a, 0xb08a5a], // Groot
  "16029a": [0xd4782b, 0x2b4f8f, 0x6b4a2b], // Rocket Raccoon
  "17001a": [0xa3161c, 0x5a1a1a, 0xd6a33a], // Star-Lord
  "18001a": [0x3f8f4a, 0x141414, 0xa9b0b8], // Gamora
  "19001a": [0x4c7a4a, 0xa3161c, 0x6b6e73], // Drax
  "20001a": [0x141414, 0x3a3a5a, 0xf2f2f2], // Venom
  "21001a": [0xf2f2f2, 0xf2c230, 0x141414], // Spectrum
  "21031a": [0xe0a526, 0xa3161c, 0x2f8f4a], // Adam Warlock
  "22001a": [0x2f6fb0, 0x5b2c83, 0x141414], // Nebula
  "23001a": [0x4a4f56, 0x9aa0a8, 0x141414], // War Machine
  "25001a": [0x2a4d8f, 0xa9b0b8, 0xf2f2f2], // Valkyrie
  "26001a": [0xb3121b, 0x2f8f4a, 0xf2c230], // Vision
  "27001a": [0xf2f2f2, 0xe05aa0, 0x2fb5c0], // Ghost-Spider
  "27030a": [0x141414, 0xd01c2c, 0x4a4a52], // Spider-Man (Miles Morales)
  "28001a": [0x141414, 0xf2c230, 0x2f74c0], // Nova
  "29001a": [0xb3121b, 0xf2b632, 0x2a2a30], // Ironheart
  "30001a": [0xd01c2c, 0x1f4fb0, 0xf2a0b0], // Spider-Ham
  "31001a": [0xd01c2c, 0xf2f2f2, 0x141414], // SP//dr
  "32001a": [0xc0c6cc, 0xd01c2c, 0xf2c230], // Colossus
  "32030a": [0x2f74c0, 0xf2c230, 0x141414], // Shadowcat
  "33001a": [0x1f3f8f, 0xf2c230, 0xd01c2c], // Cyclops
  "34001a": [0xd01c2c, 0xf2c230, 0xe86a1a], // Phoenix
  "35001a": [0xf2c230, 0x1f4fb0, 0x141414], // Wolverine
  "36001a": [0x141414, 0xa9b0b8, 0xf2f2f2], // Storm
  "37001a": [0xa0306a, 0x6b4a2b, 0x141414], // Gambit
  "38001a": [0x2f8f4a, 0xf2c230, 0x6b4a2b], // Rogue
  "40001a": [0x4a4f56, 0x2f74c0, 0xa9b0b8], // Cable
  "40037a": [0x141414, 0xf2f2f2, 0x6b6e73], // Domino
  "41001a": [0x6b3fa0, 0xe05aa0, 0x141414], // Psylocke
  "42001a": [0x1f4fb0, 0xf2f2f2, 0xd01c2c], // Angel
  "43001a": [0x141414, 0xe0a526, 0x6b6e73], // X-23
  "44001a": [0xd01c2c, 0x141414, 0x7a0a12], // Deadpool
  "45001a": [0x1f3f8f, 0xf2c230, 0x141414], // Bishop
  "45030a": [0xe0a526, 0x141414, 0x6b3fa0], // Magik
  "46001a": [0x9ed8f2, 0xf2f2f2, 0x2f74c0], // Iceman
  "47001a": [0xf2c230, 0xe05aa0, 0x2fb5c0], // Jubilee
  "48001a": [0x1f3f8f, 0xd01c2c, 0x141414], // Nightcrawler
  "49001a": [0xb3121b, 0x6b3fa0, 0xa9b0b8], // Magneto
  "50001a": [0x1a2a4a, 0x141414, 0xa9b0b8], // Maria Hill
  "50034a": [0x141414, 0x4a4f56, 0xf2f2f2], // Nick Fury
  "51001a": [0x141414, 0x6b3fa0, 0xc0c6cc], // Black Panther (Shuri)
  "52001a": [0x141414, 0xf2f2f2, 0xd01c2c], // Silk
  "53001a": [0xd01c2c, 0xf2f2f2, 0x141414], // Falcon
  "54001a": [0x141414, 0xa9b0b8, 0xd01c2c], // Winter Soldier
  "56001a": [0xe87a1a, 0x141414, 0xf2c230], // Tigra
  "56029a": [0x3f9b3a, 0xf2f2f2, 0xd01c2c], // Hulkling
  "58001a": [0xd01c2c, 0x141414, 0xf2f2f2], // Wonder Man
  "59001a": [0xe0a526, 0x9a6a2b, 0xf2f2f2], // Hercules
  "60001a": [0xd01c2c, 0x6a0a10, 0x141414], // Daredevil
  "60037a": [0xf2f2f2, 0xd01c2c, 0x141414], // Echo
  "61001a": [0x5b2c83, 0x141414, 0xf2f2f2], // Jessica Jones
  "62001a": [0xf2c230, 0x141414, 0xa9b0b8], // Luke Cage
  "63001a": [0xd01c2c, 0x6a0a10, 0x141414], // Elektra
  "64001a": [0x2f8f4a, 0xf2c230, 0x141414], // Iron Fist
};

const GREY: readonly [number, number, number] = [0x8d877d, 0x5a554e, 0x2a2622];

/** A hero's three colours (a plain grey run for a hero not listed yet). */
export const heroColours = (code: string) => HERO_COLOURS[code] ?? GREY;
