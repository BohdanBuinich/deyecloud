/* Draws the app's icons in public/ from its mark: `npm run icons`, after the mark or its
   colours change. The installed Chrome turns the SVGs into PNGs. */
import { writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { LOGO } from "../src/shared/logo.ts";

const SIDE = 512;
const COLOUR = { tile: "#15171b", house: "#f3f1ec", bolt: "#1fb877" };

/** `mark`: the width of the mark as a part of the icon's. */
interface Look {
  mark: number;
  corner: number;
  line: number;
}
/** Systems that cut their own shape get a full square. */
const APP: Look = { mark: 0.67, corner: 112, line: 1.75 };
const SQUARE: Look = { ...APP, corner: 0 };
/** The outer fifth may be cut off, so the mark stays inside the safe circle. */
const MASKABLE: Look = { mark: 0.56, corner: 0, line: 1.75 };
/** In a browser's tab it is 16 px: larger, with heavier lines. */
const TAB: Look = { mark: 0.74, corner: 112, line: 2.2 };

function draw({ mark, corner, line }: Look): string {
  const scale = (SIDE * mark) / 19; // the ground is 19 wide
  const place = (centre: number) => +(SIDE / 2 - centre * scale).toFixed(2);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIDE}" height="${SIDE}" viewBox="0 0 ${SIDE} ${SIDE}">
  <rect width="${SIDE}" height="${SIDE}" rx="${corner}" fill="${COLOUR.tile}"/>
  <g transform="translate(${place(12)} ${place(12.25)}) scale(${+scale.toFixed(3)})" fill="none" stroke="${COLOUR.house}" stroke-width="${line}" stroke-linecap="round" stroke-linejoin="round">
    <path d="${LOGO.house}"/><path d="${LOGO.bolt}" stroke="${COLOUR.bolt}"/><path d="${LOGO.ground}"/>
  </g>
</svg>
`;
}

const PNGS: [file: string, size: number, look: Look][] = [
  ["pwa-192.png", 192, APP],
  ["pwa-512.png", 512, APP],
  ["maskable-512.png", 512, MASKABLE],
  ["apple-touch-icon.png", 180, SQUARE],
  ["favicon-32.png", 32, TAB],
];

await writeFile("public/icon.svg", draw(APP));
await writeFile("public/favicon.svg", draw(TAB));
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
for (const [file, size, look] of PNGS) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<style>body { margin: 0 } svg { display: block; width: 100vw; height: 100vh }</style>${draw(look)}`,
  );
  await page.screenshot({ path: `public/${file}`, omitBackground: true });
}
await browser.close();
console.log(`Drew ${PNGS.length + 2} icons in public/`);
