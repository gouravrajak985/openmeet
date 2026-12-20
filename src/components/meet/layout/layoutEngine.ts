import { LayoutItem, LayoutParticipant, LayoutEngineParams, LayoutResult } from "./types";

/** Space between tiles, in px. */
export const TILE_GAP = 8;
/**
 * Camera tiles beside or above a main stage stack above it, so when a side panel
 * opens or closes and they glide between the column and the top row, they pass
 * in front of the screen share rather than behind it.
 */
const STRIP_Z = 3;
/** Upper bound for any tile grid or strip. */
const MAX_TILES_PER_PAGE = 49;
const SCREEN_ASPECT = 16 / 9;
/** Most camera tiles the grid shows at once; past this the last tile becomes "+N more". */
const GRID_MAX_TILES = 9;
const GRID_MAX_TILES_PHONE = 6;

type TileRef = { id: string; type: LayoutItem["type"] };

/**
 * Stable priority order for tiles:
 * 1. Pinned  2. Hand raised  3. Camera on  4. Remote before local  5. Name
 * The active speaker is highlighted by the tile border rather than reordered,
 * so the grid doesn't reshuffle every time someone talks.
 */
export function sortParticipants(
  participants: LayoutParticipant[],
  pinnedUsers: string[],
  _activeSpeakerId?: string | null,
): LayoutParticipant[] {
  const pinned = new Set(pinnedUsers);
  return [...participants].sort((a, b) => {
    const aPinned = pinned.has(a.id);
    const bPinned = pinned.has(b.id);
    if (aPinned !== bPinned) return aPinned ? -1 : 1;
    if (a.isHandRaised !== b.isHandRaised) return a.isHandRaised ? -1 : 1;
    if (a.isVideoEnabled !== b.isVideoEnabled) return a.isVideoEnabled ? -1 : 1;
    if (a.isLocal !== b.isLocal) return a.isLocal ? 1 : -1;
    return a.name.localeCompare(b.name);
  });
}

/** Tile shapes worth trying for a container. Portrait screens get taller tiles, like Meet on phones. */
function aspectCandidates(containerW: number, containerH: number, count: number): number[] {
  const ratio = containerW / containerH;
  const candidates = [16 / 9];
  if (ratio < 1.3) candidates.push(4 / 3, 1);
  if (ratio < 0.85) candidates.push(3 / 4);
  // One or two people on a phone: let the tiles fill the screen.
  if (ratio < 0.85 && count <= 2) candidates.push(9 / 16);
  return candidates;
}

/**
 * Finds the column count that gives the largest tiles for `count` items,
 * with gaps accounted for and the tile shape chosen from `aspects`.
 */
export function optimizeGrid(
  count: number,
  containerW: number,
  containerH: number,
  aspects: number | number[],
  gap = TILE_GAP,
): { cols: number; rows: number; tileW: number; tileH: number } {
  if (count <= 0 || containerW <= 0 || containerH <= 0)
    return { cols: 1, rows: 1, tileW: 0, tileH: 0 };
  const list = Array.isArray(aspects) ? aspects : [aspects];
  let best = { cols: 1, rows: 1, tileW: 0, tileH: 0 };
  let bestArea = -1;
  for (const aspect of list) {
    for (let cols = 1; cols <= count; cols++) {
      const rows = Math.ceil(count / cols);
      const cellW = (containerW - gap * (cols - 1)) / cols;
      const cellH = (containerH - gap * (rows - 1)) / rows;
      if (cellW <= 0 || cellH <= 0) continue;
      const tileW = Math.min(cellW, cellH * aspect);
      const tileH = tileW / aspect;
      const area = tileW * tileH;
      // Prefer the wider shape on (near) ties so 16:9 stays the default look.
      if (area > bestArea * 1.04) {
        bestArea = area;
        best = { cols, rows, tileW, tileH };
      }
    }
  }
  return best;
}

/** Smallest tile we accept before paginating, scaled to the screen. */
function minTileSize(containerW: number, containerH: number) {
  const small = containerW < 640 || containerH < 480;
  return small ? { w: 136, h: 96 } : { w: 196, h: 112 };
}

/** How many tiles fit at a readable size. */
export function gridCapacity(containerW: number, containerH: number): number {
  const min = minTileSize(containerW, containerH);
  let capacity = 1;
  for (let n = 2; n <= MAX_TILES_PER_PAGE; n++) {
    const g = optimizeGrid(n, containerW, containerH, aspectCandidates(containerW, containerH, n));
    if (g.tileW >= min.w && g.tileH >= min.h) capacity = n;
  }
  return capacity;
}

/** Lays tiles out in a centered grid; the last row is centered too. */
function fitGrid(
  refs: TileRef[],
  areaX: number,
  areaY: number,
  areaW: number,
  areaH: number,
  aspects: number | number[],
  zIndex = 1,
): LayoutItem[] {
  const count = refs.length;
  if (count === 0 || areaW <= 0 || areaH <= 0) return [];
  const { cols, rows, tileW, tileH } = optimizeGrid(count, areaW, areaH, aspects);
  const gridH = rows * tileH + (rows - 1) * TILE_GAP;
  const startY = areaY + (areaH - gridH) / 2;

  return refs.map((ref, i) => {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const inRow = r === rows - 1 ? count - r * cols : cols;
    const rowW = inRow * tileW + (inRow - 1) * TILE_GAP;
    const rowX = areaX + (areaW - rowW) / 2;
    return {
      id: ref.id,
      type: ref.type,
      x: Math.round(rowX + c * (tileW + TILE_GAP)),
      y: Math.round(startY + r * (tileH + TILE_GAP)),
      width: Math.round(tileW),
      height: Math.round(tileH),
      zIndex,
    };
  });
}

/**
 * Fits camera tiles into a strip (or small grid) inside the given box. When not everyone
 * fits, the last slot becomes a "+N others" tile instead of tiles spilling off-screen.
 */
function fitWithOverflow(
  people: LayoutParticipant[],
  areaX: number,
  areaY: number,
  areaW: number,
  areaH: number,
  opts: { minW: number; aspects: number[]; maxTiles?: number },
): LayoutItem[] {
  if (people.length === 0 || areaW <= 0 || areaH <= 0) return [];
  let fit = 1;
  const limit = Math.min(people.length, opts.maxTiles ?? MAX_TILES_PER_PAGE);
  for (let n = 1; n <= limit; n++) {
    const g = optimizeGrid(n, areaW, areaH, opts.aspects);
    if (g.tileW >= opts.minW) fit = n;
    else break;
  }
  if (fit >= people.length) {
    return fitGrid(
      people.map((p) => ({ id: p.id, type: "video" as const })),
      areaX,
      areaY,
      areaW,
      areaH,
      opts.aspects,
    );
  }
  const shown = people.slice(0, Math.max(fit - 1, 0));
  const hidden = people.slice(shown.length);
  const refs: TileRef[] = [
    ...shown.map((p) => ({ id: p.id, type: "video" as const })),
    { id: "__overflow", type: "overflow" },
  ];
  return fitGrid(refs, areaX, areaY, areaW, areaH, opts.aspects).map((item) =>
    item.type === "overflow"
      ? { ...item, hiddenCount: hidden.length, hiddenIds: hidden.slice(0, 3).map((p) => p.id) }
      : item,
  );
}

function single(
  id: string,
  type: LayoutItem["type"],
  w: number,
  h: number,
  aspect?: number,
  zIndex = 1,
): LayoutItem {
  if (!aspect) return { id, type, x: 0, y: 0, width: Math.round(w), height: Math.round(h), zIndex };
  let tw = w;
  let th = w / aspect;
  if (th > h) {
    th = h;
    tw = h * aspect;
  }
  return {
    id,
    type,
    x: Math.round((w - tw) / 2),
    y: Math.round((h - th) / 2),
    width: Math.round(tw),
    height: Math.round(th),
    zIndex,
  };
}

/** Moves layout items by (dx, dy). */
function shift(items: LayoutItem[], dx: number, dy: number): LayoutItem[] {
  return items.map((item) => ({
    ...item,
    x: Math.round(item.x + dx),
    y: Math.round(item.y + dy),
  }));
}

/** Stacks strip tiles above the stage (see STRIP_Z). */
function onTop(items: LayoutItem[]): LayoutItem[] {
  return items.map((item) => ({ ...item, zIndex: STRIP_Z }));
}

/** Bounding box of a set of items. */
function bounds(items: LayoutItem[]) {
  const x = Math.min(...items.map((i) => i.x));
  const y = Math.min(...items.map((i) => i.y));
  return {
    x,
    y,
    w: Math.max(...items.map((i) => i.x + i.width)) - x,
    h: Math.max(...items.map((i) => i.y + i.height)) - y,
  };
}

/**
 * A main stage (screen share or focused person) with everyone else alongside it:
 * - landscape: a column of tiles on the right, sitting right next to the stage
 *   and centred with it;
 * - landscape with a side panel open (`placement: "top"`): a centred row of tiles
 *   above the stage;
 * - portrait: a small grid underneath.
 */
function stageWithStrip(
  stage: TileRef[],
  people: LayoutParticipant[],
  w: number,
  h: number,
  stageAspect: number | number[],
  placement: "side" | "top" = "side",
): LayoutItem[] {
  // Keep your own tile in view (in the first few slots) instead of letting it fall into "+N others".
  const localIdx = people.findIndex((p) => p.isLocal);
  if (localIdx > 2) {
    const reordered = people.filter((_, i) => i !== localIdx);
    reordered.splice(2, 0, people[localIdx]);
    people = reordered;
  }
  if (people.length === 0) return fitGrid(stage, 0, 0, w, h, stageAspect, 2);
  const landscape = w >= h * 1.15;
  if (landscape && placement === "top") {
    // Row of tiles on top, centred; the stage takes the rest below. The pair is
    // centred vertically, so a width-limited stage doesn't leave a gap under it.
    const rowH = Math.round(Math.min(Math.max(h * 0.18, 90), 160));
    const tileW = rowH * (16 / 9);
    const rowItems = fitWithOverflow(people, 0, 0, w, rowH, {
      minW: tileW * 0.9,
      aspects: [16 / 9],
      maxTiles: Math.max(Math.floor((w + TILE_GAP) / (tileW + TILE_GAP)), 1),
    });
    if (rowItems.length === 0) return fitGrid(stage, 0, 0, w, h, stageAspect, 2);
    const row = bounds(rowItems);
    const stageItems = fitGrid(stage, 0, 0, w, h - row.h - TILE_GAP, stageAspect, 2);
    const main = bounds(stageItems);
    const top = (h - (row.h + TILE_GAP + main.h)) / 2;
    return [
      ...shift(stageItems, 0, top + row.h + TILE_GAP - main.y),
      ...onTop(shift(rowItems, 0, top - row.y)),
    ];
  }
  if (landscape) {
    // Column of tiles on the right. The stage and the column are kept together
    // and centred as a pair, so the tiles sit beside the share, not at the far edge.
    const stripW = Math.round(Math.min(Math.max(w * 0.2, 168), 300));
    const stageW = w - stripW - TILE_GAP;
    const stageItems = fitGrid(stage, 0, 0, stageW, h, stageAspect, 2);
    const stripItems = fitWithOverflow(people, stageW + TILE_GAP, 0, stripW, h, {
      minW: stripW,
      aspects: [16 / 9],
      maxTiles: Math.max(Math.floor((h + TILE_GAP) / (stripW / (16 / 9) + TILE_GAP)), 1),
    });
    const main = bounds(stageItems);
    const left = (w - (main.w + TILE_GAP + stripW)) / 2;
    return [
      ...shift(stageItems, left - main.x, 0),
      ...onTop(shift(stripItems, left + main.w + TILE_GAP - (stageW + TILE_GAP), 0)),
    ];
  }
  // Portrait: stage sized to the width, people share what's left below.
  const aspects = Array.isArray(stageAspect) ? stageAspect : [stageAspect];
  const stageH = Math.round(Math.min(w / Math.min(...aspects), h * 0.6));
  const stageItems = fitGrid(stage, 0, 0, w, stageH, stageAspect, 2);
  const used = Math.max(...stageItems.map((s) => s.y + s.height), 0);
  const stripY = used + TILE_GAP;
  const stripH = h - stripY;
  if (stripH < 80) return stageItems;
  const stripItems = fitWithOverflow(people, 0, stripY, w, stripH, {
    minW: Math.min(150, (w - TILE_GAP) / 2),
    aspects: [16 / 9, 4 / 3],
    maxTiles: 6,
  });
  return [...stageItems, ...onTop(stripItems)];
}

export function calculateLayout(params: LayoutEngineParams): LayoutResult {
  const {
    participants,
    screenShares,
    pinnedUsers,
    activeSpeakerId,
    viewportWidth: w,
    viewportHeight: h,
    mode,
    sidePanelOpen = false,
  } = params;
  // With a side panel beside the stage, screen-share tiles go in a row on top.
  const stripPlacement = sidePanelOpen ? "top" : "side";
  const empty: LayoutResult = { items: [] };
  if (w <= 0 || h <= 0) return empty;

  const sorted = sortParticipants(participants, pinnedUsers, activeSpeakerId);
  const pinned = sorted.filter((p) => pinnedUsers.includes(p.id));
  const speaker =
    sorted.find((p) => p.id === activeSpeakerId && !p.isLocal) ||
    sorted.find((p) => !p.isLocal) ||
    sorted[0];
  const focusPerson = pinned[0] || speaker;
  const screens: TileRef[] = screenShares.map((s) => ({ id: s.id, type: "screen" }));
  const hasScreens = screens.length > 0;
  const STAGE_ASPECT: number | number[] = SCREEN_ASPECT;

  // A pin beats an automatic screen-share stage in the focus layouts.
  const screenFirst = hasScreens && pinned.length === 0;

  let activeMode = mode;
  if (hasScreens && activeMode === "grid") activeMode = "presenter";

  if (activeMode === "spotlight") {
    if (screenFirst)
      return {
        items: [
          single(
            screens[0].id,
            "screen",
            w,
            h,
            Array.isArray(STAGE_ASPECT) ? undefined : STAGE_ASPECT,
          ),
        ],
      };
    if (!focusPerson) return empty;
    return { items: [single(focusPerson.id, "video", w, h)] };
  }

  if (activeMode === "content-first" && hasScreens) {
    return { items: fitGrid(screens, 0, 0, w, h, STAGE_ASPECT) };
  }

  if (activeMode === "presenter" && hasScreens) {
    return { items: stageWithStrip(screens, sorted, w, h, STAGE_ASPECT, stripPlacement) };
  }

  if (activeMode === "sidebar" && sorted.length > 0) {
    if (screenFirst)
      return { items: stageWithStrip(screens, sorted, w, h, STAGE_ASPECT, stripPlacement) };
    if (!focusPerson) return empty;
    const rest = sorted.filter((p) => p.id !== focusPerson.id);
    const stageAspect = w >= h * 1.15 ? 16 / 9 : [16 / 9, 4 / 3, 1];
    return {
      ...empty,
      items: stageWithStrip([{ id: focusPerson.id, type: "video" }], rest, w, h, stageAspect),
    };
  }

  if (activeMode === "pip" && sorted.length > 0) {
    const background: TileRef | null = screenFirst
      ? screens[0]
      : focusPerson
        ? { id: focusPerson.id, type: "video" }
        : null;
    if (!background) return empty;
    const backgroundItem = single(
      background.id,
      background.type,
      w,
      h,
      background.type === "screen" ? SCREEN_ASPECT : undefined,
    );
    const floater =
      sorted.find((p) => p.isLocal && p.id !== background.id) ||
      sorted.find((p) => p.id !== background.id);
    if (!floater) return { items: [backgroundItem] };
    const pipW = Math.round(Math.min(Math.max(w * 0.22, 128), 320));
    const pipH = Math.round(pipW * (9 / 16));
    return {
      ...empty,
      items: [
        backgroundItem,
        {
          id: floater.id,
          type: "video",
          x: Math.round(w - pipW - 12),
          y: Math.round(h - pipH - 12),
          width: pipW,
          height: pipH,
          zIndex: 10,
        },
      ],
    };
  }

  // GRID (also the fallback for focus layouts with nothing to focus on)
  if (sorted.length === 0)
    return hasScreens ? { items: fitGrid(screens, 0, 0, w, h, STAGE_ASPECT) } : empty;
  // Like Meet's default view: up to 9 tiles (6 on phones). Past that, the last tile
  // becomes "+N more" and opens the participants list. Your own tile always stays.
  const cap = Math.min(gridCapacity(w, h), w < 640 ? GRID_MAX_TILES_PHONE : GRID_MAX_TILES);
  if (sorted.length <= cap) {
    const refs = sorted.map((p) => ({ id: p.id, type: "video" as const }));
    return { items: fitGrid(refs, 0, 0, w, h, aspectCandidates(w, h, refs.length)) };
  }
  const local = sorted.find((p) => p.isLocal);
  const others = sorted.filter((p) => !p.isLocal);
  const shown = [...others.slice(0, local ? cap - 2 : cap - 1), ...(local ? [local] : [])];
  const shownIds = new Set(shown.map((p) => p.id));
  const hidden = sorted.filter((p) => !shownIds.has(p.id));
  const refs: TileRef[] = [
    ...shown.map((p) => ({ id: p.id, type: "video" as const })),
    { id: "__overflow", type: "overflow" },
  ];
  return {
    items: fitGrid(refs, 0, 0, w, h, aspectCandidates(w, h, refs.length)).map((item) =>
      item.type === "overflow"
        ? { ...item, hiddenCount: hidden.length, hiddenIds: hidden.slice(0, 3).map((p) => p.id) }
        : item,
    ),
  };
}
