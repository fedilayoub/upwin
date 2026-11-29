import { describe, expect, it } from "vitest";
import {
  outputSize,
  sourceRect,
  fitContain,
  anchorFromMarker,
  bubbleRect,
  cameraRect,
  cameraSquare,
  framePxPerCss,
} from "./layout";
describe("fixed recording layout", () => {
  it("fits 4K and rounds odd dimensions without upscaling", () => {
    expect(outputSize({ w: 3840, h: 2160 }, null)).toEqual({
      w: 1920,
      h: 1080,
    });
    expect(outputSize({ w: 641, h: 481 }, null)).toEqual({ w: 640, h: 480 });
  });
  it("crops at source edges and rejects a tiny crop", () => {
    expect(
      sourceRect({ w: 1920, h: 1080 }, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }),
    ).toEqual({ x: 960, y: 540, w: 960, h: 540 });
    expect(() =>
      outputSize({ w: 1920, h: 1080 }, { x: 0, y: 0, w: 0.01, h: 0.01 }),
    ).toThrow("AREA_TOO_SMALL");
  });
  it("letterboxes an aspect change", () => {
    expect(fitContain({ w: 1000, h: 1000 }, { w: 1920, h: 1080 })).toEqual({
      x: 420,
      y: 0,
      w: 1080,
      h: 1080,
    });
    expect(cameraSquare({ w: 640, h: 480 })).toEqual({
      x: 80,
      y: 0,
      w: 480,
      h: 480,
    });
  });
  for (const corner of [
    "top-left",
    "top-right",
    "bottom-left",
    "bottom-right",
  ] as const)
    for (const size of ["sm", "md", "lg"] as const)
      it(`${corner} ${size} stays inside output`, () => {
        const r = bubbleRect({ w: 640, h: 360 }, corner, size);
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.x + r.w).toBeLessThanOrEqual(640);
        expect(r.y + r.h).toBeLessThanOrEqual(360);
        expect(r.w).toBe(360 * { sm: 0.18, md: 0.24, lg: 0.32 }[size]);
      });
  it("measures the page against the frame, never the device pixel ratio", () => {
    // A 2x MacBook (1512x982 DIPs) picked as a screen arrives capped at 1662x1080.
    const page = { innerW: 1400, outerW: 1512, screenW: 1512, zoom: 1 };
    const perCss = framePxPerCss("monitor", 1662, page);
    expect(perCss).toBeCloseTo(1662 / 1512, 6);
    // The page bubble (sm, 120 CSS px) and the compositor's camera are the same size.
    expect(bubbleRect({ w: 1662, h: 1080 }, "bottom-right", "sm", perCss).w).toBeCloseTo(
      120 * (1662 / 1512),
      6,
    );
    // A zoomed page draws a bigger bubble, and so does the compositor.
    expect(framePxPerCss("monitor", 1662, { ...page, zoom: 1.25 })).toBeCloseTo(
      1.25 * (1662 / 1512),
      6,
    );
    // A window spans the browser window; a tab spans the viewport, zoom included.
    expect(framePxPerCss("window", 1512, page)).toBe(1);
    expect(framePxPerCss("browser", 2800, page)).toBe(2);
    expect(framePxPerCss(undefined, 2800, { ...page, zoom: 2 })).toBe(2);
  });
  it("sizes a page-sized camera in output pixels", () => {
    for (const [size, css] of [
      ["sm", 120],
      ["md", 168],
      ["lg", 232],
    ] as const) {
      const r = bubbleRect({ w: 1662, h: 1080 }, "bottom-right", size, 1.1);
      expect(r.w).toBeCloseTo(css * 1.1, 6);
      expect(r.x + r.w).toBeLessThanOrEqual(1662);
      expect(r.y + r.h).toBeLessThanOrEqual(1080);
    }
    expect(bubbleRect({ w: 1280, h: 720 }, "top-left", "sm", 1).w).toBe(120);
  });
  it("keeps a page-sized camera inside a small output", () => {
    const r = bubbleRect({ w: 320, h: 180 }, "bottom-left", "lg", 2);
    expect(r.w).toBeCloseTo(180 * 0.94, 6);
    expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.y + r.h).toBeLessThanOrEqual(180);
  });
  it("falls back to a share of the output without a page scale", () => {
    expect(bubbleRect({ w: 1920, h: 1080 }, "top-left", "md", null).w).toBe(
      1080 * 0.24,
    );
    expect(bubbleRect({ w: 1920, h: 1080 }, "top-left", "md", 0).w).toBe(
      1080 * 0.24,
    );
  });
  describe("the compositor's camera takes the page bubble's place", () => {
    // A 2x MacBook (1512x982 DIPs) picked as a screen, captured at 1662x1080. Edge's vertical
    // tabs (60 DIPs) sit left of the viewport and the toolbar (90 DIPs) above it.
    const frame = { w: 1662, h: 1080 },
      whole = { x: 0, y: 0, ...frame },
      page = { innerW: 1452, outerW: 1512, screenW: 1512, zoom: 1 },
      perCss = 1662 / 1512,
      origin = { x: 60 * perCss, y: 90 * perCss };
    const marker = { x: 500, y: 700, w: 400, h: 60 };
    const spot = {
      x: origin.x + 700 * perCss,
      y: origin.y + 730 * perCss,
      frameW: 1662,
      frameH: 1080,
    };
    const place = {
      corner: "bottom-right" as const,
      size: "sm" as const,
      point: { x: 100, y: 500 },
      surface: "monitor",
      page,
    };
    it("finds the viewport in the frame from the marker", () => {
      const anchor = anchorFromMarker(spot, marker, perCss);
      expect(anchor.x).toBeCloseTo(origin.x, 6);
      expect(anchor.y).toBeCloseTo(origin.y, 6);
    });
    it("draws the camera where the bubble is on the screen", () => {
      const anchor = anchorFromMarker(spot, marker, perCss);
      const r = cameraRect(frame, frame, whole, whole, { ...place, anchor });
      expect(r.x).toBeCloseTo(origin.x + 100 * perCss, 6);
      expect(r.y).toBeCloseTo(origin.y + 500 * perCss, 6);
      expect(r.w).toBeCloseTo(120 * perCss, 6);
      // The same spot when the frame comes in at another size.
      const half = { w: 831, h: 540 };
      const small = cameraRect(half, half, { x: 0, y: 0, ...half }, { x: 0, y: 0, ...half }, {
        ...place,
        anchor,
      });
      expect(small.x).toBeCloseTo(r.x / 2, 6);
      expect(small.y).toBeCloseTo(r.y / 2, 6);
    });
    it("places a tab's camera from the viewport, with no marker", () => {
      // A 1400-px viewport at 2x, scaled into a 1920-wide output; an area crop offsets it.
      const tab = { w: 2800, h: 1600 },
        out = { w: 1920, h: 1080 },
        dest = fitContain(tab, out);
      const r = cameraRect(out, tab, { x: 0, y: 0, ...tab }, dest, {
        ...place,
        surface: "browser",
        page: { ...page, innerW: 1400 },
        anchor: null,
      });
      const scale = 2 * (dest.w / 2800);
      expect(r.x).toBeCloseTo(dest.x + 100 * scale, 6);
      expect(r.y).toBeCloseTo(dest.y + 500 * scale, 6);
      const crop = { x: 400, y: 200, w: 1600, h: 900 },
        cropDest = fitContain(crop, out);
      const cropped = cameraRect(out, tab, crop, cropDest, {
        ...place,
        point: { x: 300, y: 300 },
        surface: undefined,
        page: { ...page, innerW: 1400 },
        anchor: null,
      });
      const k = cropDest.w / crop.w;
      expect(cropped.x).toBeCloseTo((300 * 2 - 400) * k, 6);
      expect(cropped.y).toBeCloseTo((300 * 2 - 200) * k, 6);
    });
    it("keeps the camera inside the video", () => {
      const anchor = anchorFromMarker(spot, marker, perCss);
      const r = cameraRect(frame, frame, whole, whole, {
        ...place,
        point: { x: 1500, y: 960 },
        anchor,
      });
      expect(r.x + r.w).toBeLessThanOrEqual(frame.w);
      expect(r.y + r.h).toBeLessThanOrEqual(frame.h);
    });
    it("takes its corner without an anchor or a point, and a share without geometry", () => {
      const sized = bubbleRect(frame, "bottom-right", "sm", perCss);
      expect(cameraRect(frame, frame, whole, whole, { ...place, anchor: null })).toEqual(sized);
      expect(
        cameraRect(frame, frame, whole, whole, {
          ...place,
          point: null,
          anchor: anchorFromMarker(spot, marker, perCss),
        }),
      ).toEqual(sized);
      expect(
        cameraRect(frame, frame, whole, whole, { ...place, page: null, anchor: null }),
      ).toEqual(bubbleRect(frame, "bottom-right", "sm"));
    });
  });
});
