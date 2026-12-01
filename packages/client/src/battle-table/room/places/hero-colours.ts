/**
 * Each hero's two colours, for their deck box on the hero shelf (`hero-shelf.ts`), taken from the character's costume:
 * flat, two-tone, never a gradient (Adam, 2026-12-01: three-colour gradients looked "like clip art from the 90s"). The
 * first is the box's main colour (its frame, sides and lid top), never near-black so it shows on the dark shelf; the
 * second its accent (the band along the foot, the rule under "Hero deck", the stripes on the sides). Keyed by the
 * identity card's code, as `hero-catalogue.ts` is. Heroes side by side on the shelf (release order) never share a main
 * colour (Adam, 2026-12-01: Spider-Man, Captain Marvel and Iron Man all read as red); `hero-colours.test.ts` checks
 * that, and fails on a hero without colours.
 */
export const HERO_COLOURS: Readonly<Record<string, readonly [main: number, accent: number]>> = {
  "01001a": [0xd01c2c, 0x1f4fb0], // Spider-Man
  "01010a": [0x1b3f8f, 0xf2c230], // Captain Marvel
  "01019a": [0x3f9b3a, 0xf2f2f2], // She-Hulk
  "01029a": [0xd9a520, 0xb3121b], // Iron Man
  "01040a": [0xb8bcc4, 0x141418], // Black Panther
  "03001a": [0x1d3f8f, 0xd01c2c], // Captain America
  "04001a": [0x5b2c83, 0x141414], // Hawkeye
  "04031a": [0xd01c2c, 0xf2c230], // Spider-Woman
  "05001a": [0x2a5bd0, 0xd01c2c], // Ms. Marvel
  "06001a": [0xa9b0b8, 0xb3121b], // Thor
  "08001a": [0xd01c2c, 0x141414], // Black Widow
  "09001a": [0x1e3a8a, 0xa3161c], // Doctor Strange
  "10001a": [0x3f9b3a, 0x5b2c83], // Hulk
  "12001a": [0xd01c2c, 0x9aa0a8], // Ant-Man
  "13001a": [0xf2c230, 0x141414], // Wasp
  "14001a": [0x2f74c0, 0xc0c6cc], // Quicksilver
  "15001a": [0xa01c3c, 0x141414], // Scarlet Witch
  "16001a": [0x7a5430, 0x5c8a3a], // Groot
  "16029a": [0x2b5fa8, 0xd4782b], // Rocket Raccoon
  "17001a": [0x8a1a1a, 0xd6a33a], // Star-Lord
  "18001a": [0x3f8f4a, 0x141414], // Gamora
  "19001a": [0x6a7480, 0xa3161c], // Drax
  "20001a": [0xe8e8e8, 0x141414], // Venom
  "21001a": [0x6b3fa0, 0xf2c230], // Spectrum
  "21031a": [0xe0a526, 0xa3161c], // Adam Warlock
  "22001a": [0x2f6fb0, 0x5b2c83], // Nebula
  "23001a": [0x5a6068, 0x141414], // War Machine
  "25001a": [0xc0c6cc, 0x2a4d8f], // Valkyrie
  "26001a": [0x2f8f4a, 0xb3121b], // Vision
  "27001a": [0xf2f2f2, 0xe05aa0], // Ghost-Spider
  "27030a": [0xd01c2c, 0x141414], // Spider-Man (Miles Morales)
  "28001a": [0x2f74c0, 0xf2c230], // Nova
  "29001a": [0xf2b632, 0xb3121b], // Ironheart
  "30001a": [0xf2a0b0, 0xd01c2c], // Spider-Ham
  "31001a": [0xf2f2f2, 0xd01c2c], // SP//dr
  "32001a": [0x8a96a3, 0xd01c2c], // Colossus
  "32030a": [0x6b3fa0, 0x141414], // Shadowcat
  "33001a": [0x1f3f8f, 0xf2c230], // Cyclops
  "34001a": [0xd01c2c, 0xf2c230], // Phoenix
  "35001a": [0xf2c230, 0x1f4fb0], // Wolverine
  "36001a": [0xc8ccd2, 0x141414], // Storm
  "37001a": [0xa0306a, 0x141414], // Gambit
  "38001a": [0x2f8f4a, 0xf2c230], // Rogue
  "40001a": [0x5a6068, 0x2f74c0], // Cable
  "40037a": [0xe8e8e8, 0x141414], // Domino
  "41001a": [0x6b3fa0, 0xe05aa0], // Psylocke
  "42001a": [0x1f4fb0, 0xf2f2f2], // Angel
  "43001a": [0xe0a526, 0x141414], // X-23
  "44001a": [0xd01c2c, 0x141414], // Deadpool
  "45001a": [0x1f3f8f, 0xf2c230], // Bishop
  "45030a": [0xe0a526, 0x6b3fa0], // Magik
  "46001a": [0xd6ecf7, 0x2f74c0], // Iceman
  "47001a": [0xe05aa0, 0xf2c230], // Jubilee
  "48001a": [0x1f3f8f, 0xd01c2c], // Nightcrawler
  "49001a": [0x6b3fa0, 0xb3121b], // Magneto
  "50001a": [0xc0c6cc, 0x2a3a5a], // Maria Hill
  "50034a": [0x5a6068, 0xf2f2f2], // Nick Fury
  "51001a": [0x6b3fa0, 0x141414], // Black Panther (Shuri)
  "52001a": [0xe8e8e8, 0xd01c2c], // Silk
  "53001a": [0xd01c2c, 0xf2f2f2], // Falcon
  "54001a": [0x4a5058, 0xd01c2c], // Winter Soldier
  "56001a": [0xe87a1a, 0x141414], // Tigra
  "56029a": [0x3f9b3a, 0xf2f2f2], // Hulkling
  "58001a": [0x6b3fa0, 0xd01c2c], // Wonder Man
  "59001a": [0xe0a526, 0x7a5430], // Hercules
  "60001a": [0xd01c2c, 0x141414], // Daredevil
  "60037a": [0xf2f2f2, 0xd01c2c], // Echo
  "61001a": [0x5b2c83, 0xf2f2f2], // Jessica Jones
  "62001a": [0xf2c230, 0x141414], // Luke Cage
  "63001a": [0xd01c2c, 0x141414], // Elektra
  "64001a": [0x2f8f4a, 0xf2c230], // Iron Fist
};

const GREY: readonly [main: number, accent: number] = [0x8d877d, 0x2a2622];

/** A hero's two colours (plain greys for a hero not listed yet). */
export const heroColours = (code: string) => HERO_COLOURS[code] ?? GREY;
