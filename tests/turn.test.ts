// @ts-nocheck: node runs this directly; the app's type checker has no node types.
// Turning and flipping the picture and its items. Run with `npm test`.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (e) {
      if (specifier.startsWith(".") && !specifier.endsWith(".ts")) return next(specifier + ".ts", context);
      throw e;
    }
  },
});
const { angle, emptyDoc, turnedBox, upgradeDoc } = await import("../src/lib/editor/doc.ts");
const { applyCut, cutSize, removeCuts } = await import("../src/lib/editor/cutout.ts");
const { eachStep, middle, sameTurn, setAngle, stepsBack, stepsTo, turnBy, turnDoc, turnPoint, turnSides, turnSize } = await import("../src/lib/editor/turn.ts");

const OPS = ["left", "right", "side", "down"];
const W = 400, H = 300;
const measure = () => ({ w: 80, h: 20 });
const near = (a, b, msg = "") => {
  if (typeof a === "number" && typeof b === "number") assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} isn't ${b}`);
  else if (a && b && typeof a === "object") {
    assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort(), msg);
    for (const k of Object.keys(a)) near(a[k], b[k], `${msg}.${k}`);
  } else assert.equal(a, b, msg);
};
const full = () => {
  const d = emptyDoc();
  d.crop = { x: 10, y: 20, w: 300, h: 200 };
  d.patches = [{ x: 5, y: 6, w: 30, h: 20, fill: "auto", mask: [0, 0, 1, 0.25, 0.5, 1] }];
  d.canvas.tornSides = "b";
  d.anns = [
    { id: "line", type: "line", x1: 10, y1: 20, x2: 90, y2: 50, cx: 30, cy: 5 },
    { id: "bent", type: "line", x1: 10, y1: 20, x2: 90, y2: 50, cx: null, cy: null },
    { id: "box", type: "shape", shape: "rect", x: 40, y: 50, w: 60, h: 20, points: [], rotation: 30 },
    { id: "oval", type: "shape", shape: "ellipse", x: 40, y: 50, w: 60, h: 20, points: [], rotation: -20 },
    { id: "poly", type: "shape", shape: "polygon", x: 1, y: 2, w: 8, h: 7, points: [1, 2, 9, 4, 5, 9], rotation: 0 },
    { id: "text", type: "text", x: 100, y: 60, text: "hi", rotation: 15 },
    { id: "call", type: "callout", x: 120, y: 70, w: 90, h: 40, shape: "sign", points: "r", tail: "wedge", tails: [{ x: 60, y: 200 }], rotation: 0 },
    { id: "step", type: "step", shape: "circle", x: 33, y: 44, size: 20, rotation: 0 },
    { id: "pin", type: "step", shape: "pin", x: 33, y: 44, size: 20, rotation: 0 },
    { id: "stamp", type: "stamp", x: 200, y: 100, size: 50, value: "x", rotation: 10 },
    { id: "pen", type: "pen", points: [1, 2, 3, 4, 50, 60] },
    { id: "hl", type: "highlight", x: 10, y: 10, w: 50, h: 12 },
    { id: "blur", type: "blur", x: 70, y: 80, w: 100, h: 30 },
    { id: "spot", type: "spotlight", x: 70, y: 80, w: 100, h: 30 },
    { id: "mag", type: "magnify", x: 200, y: 200, sx: 50, sy: 60, sr: 10, zoom: 2 },
    { id: "piece", type: "piece", x: 5, y: 6, w: 70, h: 30, src: { x: 10, y: 11, w: 70, h: 30 }, mask: [0, 0, 1, 0, 1, 1], redact: [{ id: "r", type: "blur", x: 12, y: 13, w: 5, h: 6 }], rotation: 25 },
    { id: "pic", type: "picture", x: 5, y: 6, w: 70, h: 30, picture: "p", rotation: 40 },
  ];
  return d;
};
const run = (d, ...ops) => eachStep(ops, { w: W, h: H }, (op, s) => turnDoc(d, op, s, measure));

test("turning all the way round, or flipping twice, changes nothing", () => {
  for (const ops of [Array(4).fill("right"), Array(4).fill("left"), ["left", "right"], ["side", "side"], ["down", "down"]]) {
    const d = full();
    applyCut(d, { axis: "y", at: 250, size: 20, seam: "wave", gap: 5, depth: 6 });
    applyCut(d, { axis: "x", at: 350, size: 11, seam: "zigzag", gap: 5, depth: 6 });
    const was = structuredClone(d);
    run(d, ...ops);
    near(d, was, ops.join(" "));
  }
});

test("the turn that's kept matches the steps taken", () => {
  for (const a of OPS) for (const b of OPS) for (const c of OPS) {
    let t = { q: 0, flip: false };
    const p = { x: 7, y: 11 };
    let want = p;
    eachStep([a, b, c], { w: W, h: H }, (op, s) => ((t = turnBy(t, op)), (want = turnPoint(op, s, want))));
    let got = p;
    const size = eachStep(stepsTo(t), { w: W, h: H }, (op, s) => (got = turnPoint(op, s, got)));
    assert.deepEqual(got, want, [a, b, c].join(" "));
    let back = got;
    eachStep(stepsBack(t), size, (op, s) => (back = turnPoint(op, s, back)));
    assert.deepEqual(back, p);
  }
});

test("what's covered stays covered, and holes and crop go along", () => {
  for (const op of OPS) {
    const d = full();
    run(d, op);
    const blur = d.anns.find((a) => a.id === "blur");
    const pts = [[70, 80], [170, 110]].map(([x, y]) => turnPoint(op, { w: W, h: H }, { x, y }));
    assert.deepEqual([blur.x, blur.y, blur.x + blur.w, blur.y + blur.h], [Math.min(pts[0].x, pts[1].x), Math.min(pts[0].y, pts[1].y), Math.max(pts[0].x, pts[1].x), Math.max(pts[0].y, pts[1].y)]);
    const c = turnPoint(op, { w: W, h: H }, { x: 160, y: 120 });
    assert.deepEqual({ x: d.crop.x + d.crop.w / 2, y: d.crop.y + d.crop.h / 2 }, c);
  }
});

test("words turn with the picture, but a flip leaves them readable", () => {
  const of = (op, id) => {
    const d = full();
    run(d, op);
    return d.anns.find((a) => a.id === id);
  };
  assert.equal(of("right", "call").rotation, 90);
  assert.equal(of("left", "call").rotation, -90);
  for (const op of OPS) {
    const was = full().anns.find((a) => a.id === "call"), now = of(op, "call");
    near(middle(now, measure), turnPoint(op, { w: W, h: H }, middle(was, measure)), op);
    near(now.tails[0], turnPoint(op, { w: W, h: H }, was.tails[0]), op);
  }
  for (const op of ["side", "down"]) {
    assert.equal(of(op, "call").rotation, 0);
    assert.equal(of(op, "text").rotation, -15);
  }
  // A pasted image is part of the picture: mirrored.
  assert.equal(of("side", "pic").flip, true);
  assert.equal(of("down", "pic").rotation, 140);
  assert.equal(of("right", "pic").flip, undefined);
  // A pin stays upright, and its tip stays on what it points at.
  const pin = of("down", "pin");
  near({ x: pin.x, y: pin.y + 34 }, { x: 33, y: H - (44 + 34) }, "pin");
});

test("a torn bottom becomes a torn left edge after a turn to the right", () => {
  assert.equal(turnSides("right", "b"), "l");
  assert.equal(turnSides("left", "b"), "r");
  assert.equal(turnSides("side", "bl"), "rb");
  assert.equal(turnSides("down", "bl"), "tl");
});

test("cuts turned with the picture still map and undo", () => {
  for (const op of OPS) {
    const a = full(), b = full();
    const cut = { axis: "y", at: 130, size: 40, seam: "wave", gap: 10, depth: 12 };
    const keep = (d) => (d.anns = d.anns.filter((x) => x.type === "line" || x.type === "pen"));
    keep(a), keep(b);
    applyCut(a, cut);
    run(a, op);
    const s = turnSize(op, { w: W, h: H });
    assert.deepEqual(cutSize(a.cuts[0], s.w, s.h), turnSize(op, cutSize(cut, W, H)));
    // Taking the cut away after the turn is the same as turning without it.
    removeCuts(a);
    run(b, op);
    near(a.anns, b.anns, op);
  }
});

test("an item turns around its middle", () => {
  const items = full().anns.filter((a) => a.rotation !== undefined && a.shape !== "polygon");
  for (const a of items) {
    const next = { ...a, ...setAngle(a, 200, measure) };
    assert.equal(next.rotation, -160);
    near(middle(next, measure), middle(a, measure), a.id);
  }
  assert.deepEqual([angle(0), angle(180), angle(-180), angle(450)], [0, 180, 180, 90]);
  near(turnedBox({ x: 10, y: 10, w: 4, h: 2, rotation: 90 }), { x: 8, y: 10, w: 2, h: 4 });
});

test("older projects open unturned", () => {
  assert.ok(sameTurn(upgradeDoc({ anns: [] }).turn, { q: 0, flip: false }));
});

test("a flipped signpost points the other way, and keeps its words", () => {
  const after = (points, op) => {
    const d = full();
    d.anns = d.anns.filter((a) => a.id === "call");
    d.anns[0].points = points;
    run(d, op);
    return d.anns[0].points;
  };
  assert.deepEqual(["r", "l", "u", "d"].map((p) => after(p, "side")), ["l", "r", "u", "d"]);
  assert.deepEqual(["r", "l", "u", "d"].map((p) => after(p, "down")), ["r", "l", "d", "u"]);
  // Turned, its angle does it.
  assert.equal(after("r", "right"), "r");
});
