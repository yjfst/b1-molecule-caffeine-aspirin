#!/usr/bin/env node
/**
 * Headless Playwright production-build WebGL end-to-end verifier.
 */

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");
const DIST_DIR = path.join(REPO_ROOT, "reference_app", "dist");
const SCREENSHOT_DIR = path.join(__dirname, "verification_screenshots");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

let passCount = 0;
let failCount = 0;
const failures = [];

function check(condition, label, detail = "") {
  if (condition) {
    passCount += 1;
    console.log(`  [PASS] ${label}${detail ? ` (${detail})` : ""}`);
  } else {
    failCount += 1;
    const msg = `${label}${detail ? ` -> ${detail}` : ""}`;
    failures.push(msg);
    console.error(`  [FAIL] ${msg}`);
  }
}

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
      let relPath = decodeURIComponent(reqUrl.pathname);
      if (relPath === "/") relPath = "/index.html";
      const filePath = path.resolve(rootDir, "." + relPath);
      if (!filePath.startsWith(rootDir)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404);
        res.end("Not Found");
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
        "Cache-Control": "no-store",
      });
      fs.createReadStream(filePath).pipe(res);
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function launchBrowser() {
  const webglArgs = [
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-webgl",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
    "--no-sandbox",
  ];

  const envChannel = process.env.PLAYWRIGHT_CHANNEL;
  const attempts = envChannel
    ? [{ label: `env:${envChannel}`, opts: { headless: true, channel: envChannel, args: webglArgs } }]
    : [
        { label: "system chrome", opts: { headless: true, channel: "chrome", args: webglArgs } },
        { label: "system msedge", opts: { headless: true, channel: "msedge", args: webglArgs } },
        { label: "bundled chromium", opts: { headless: true, args: webglArgs } },
      ];

  let lastErr = null;
  for (const attempt of attempts) {
    try {
      const browser = await chromium.launch(attempt.opts);
      console.log(`  Launched Chromium via ${attempt.label} (SwiftShader WebGL enabled)`);
      return browser;
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(`Unable to launch browser via chrome/msedge/chromium: ${lastErr?.message}`);
}

async function sampleCanvasMetrics(page) {
  return page.evaluate(() => {
    const canvas = document.querySelector('[data-testid="webgl-viewport"] canvas');
    if (!canvas) return null;
    const w = 160;
    const h = 100;
    const tmp = document.createElement("canvas");
    tmp.width = w;
    tmp.height = h;
    const ctx = tmp.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(canvas, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;

    let fgPixels = 0;
    let redPixels = 0;
    let bluePixels = 0;
    let lightPixels = 0;
    let grayPixels = 0;
    const luma = [];

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];
      const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      luma.push(Math.round(y));

      if (a > 20) {
        fgPixels += 1;
        if (r > 135 && r - g > 45 && r - b > 45) redPixels += 1;
        if (b > 135 && b - r > 35) bluePixels += 1;
        if (r > 175 && g > 175 && b > 175) lightPixels += 1;
        if (r > 55 && r < 170 && Math.abs(r - g) < 30 && Math.abs(g - b) < 40) grayPixels += 1;
      }
    }

    const total = w * h;
    return {
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
      fgRatio: fgPixels / total,
      redPixels,
      bluePixels,
      lightPixels,
      grayPixels,
      luma,
    };
  });
}

function computeMeanLumaDiff(sampleA, sampleB) {
  if (!sampleA || !sampleB || sampleA.luma.length !== sampleB.luma.length) return 0;
  let sum = 0;
  for (let i = 0; i < sampleA.luma.length; i += 1) {
    sum += Math.abs(sampleA.luma[i] - sampleB.luma[i]);
  }
  return sum / sampleA.luma.length;
}

async function saveVerifiedScreenshot(page, filename) {
  // Move cursor to neutral empty canvas area so transient hover tooltips never obstruct labels
  await page.mouse.move(720, 120);
  await page.waitForTimeout(120);
  const outPath = path.join(SCREENSHOT_DIR, filename);
  await page.screenshot({ path: outPath, type: "png" });
  const buf = fs.readFileSync(outPath);
  const isPng =
    buf.length > 20000 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47;
  check(isPng, `Screenshot saved & valid PNG: ${filename}`, `${(buf.length / 1024).toFixed(1)} KB`);
}

async function waitSettle(page, ms = 580) {
  await page.waitForTimeout(ms);
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  );
}

async function clickAtomIn3D(page, moleculeId, atomId) {
  const pos = await page.evaluate(
    ({ mId, aId }) => window.__MOL_LAB_DEBUG__?.getAtomScreenPosition(mId, aId) ?? null,
    { mId: moleculeId, aId: atomId }
  );
  if (!pos || !pos.visible) {
    throw new Error(`Atom ${moleculeId}.${atomId} not projected visibly on screen`);
  }
  await page.mouse.click(pos.x, pos.y);
  await waitSettle(page, 180);
  return pos;
}

async function main() {
  console.log("========================================================================");
  console.log("  B1 Visual Coding 3D Molecule Lab - Playwright WebGL E2E Verifier");
  console.log("========================================================================");

  check(
    fs.existsSync(path.join(DIST_DIR, "index.html")),
    "Production build reference_app/dist/index.html exists"
  );
  if (!fs.existsSync(path.join(DIST_DIR, "index.html"))) {
    console.error("Run 'cd reference_app && npm run build' before verify_app.mjs");
    process.exit(1);
  }

  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

  const { server, url } = await startStaticServer(DIST_DIR);
  console.log(`  Serving reference_app/dist at ${url}`);

  let browser;
  const consoleErrors = [];
  const pageErrors = [];
  const externalRequests = [];

  try {
    browser = await launchBrowser();
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
      acceptDownloads: true,
    });
    const page = await context.newPage();

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(String(err));
    });
    page.on("request", (req) => {
      const reqUrl = req.url();
      if (
        !reqUrl.startsWith(url) &&
        !reqUrl.startsWith("data:") &&
        !reqUrl.startsWith("blob:")
      ) {
        externalRequests.push(reqUrl);
      }
    });

    console.log("\n[1/7] Loading production app & verifying initial WebGL render...");
    await page.goto(url, { waitUntil: "networkidle" });
    await waitSettle(page, 700);

    const initDebug = await page.evaluate(() => window.__MOL_LAB_DEBUG__?.getState() ?? null);
    check(Boolean(initDebug), "Debug telemetry hook active");
    check(
      initDebug?.viewMode === "caffeine" && initDebug?.renderMode === "ball_and_stick",
      "Default view is Caffeine Ball-and-Stick",
      `${initDebug?.viewMode} / ${initDebug?.renderMode}`
    );
    check(initDebug?.visibleAtomCount === 24, "Caffeine renders all 24 atoms initially");

    const sampleCaffeine = await sampleCanvasMetrics(page);
    check(
      sampleCaffeine &&
        sampleCaffeine.canvasWidth === 1440 &&
        sampleCaffeine.canvasHeight === 900 &&
        sampleCaffeine.fgRatio > 0.03 &&
        sampleCaffeine.fgRatio < 0.85,
      "WebGL canvas non-black & well-framed",
      `size=${sampleCaffeine?.canvasWidth}x${sampleCaffeine?.canvasHeight}, fgRatio=${((sampleCaffeine?.fgRatio ?? 0) * 100).toFixed(1)}%`
    );
    check(
      sampleCaffeine &&
        sampleCaffeine.redPixels > 25 &&
        sampleCaffeine.bluePixels > 30 &&
        sampleCaffeine.lightPixels > 35 &&
        sampleCaffeine.grayPixels > 40,
      "Distinct CPK hues rendered (O red, N blue, H white, C graphite)",
      `R=${sampleCaffeine?.redPixels}, B=${sampleCaffeine?.bluePixels}, H=${sampleCaffeine?.lightPixels}, C=${sampleCaffeine?.grayPixels}`
    );

    const hudOcclusion = await page.evaluate(() => {
      const molBounds = window.__MOL_LAB_DEBUG__?.getMoleculeScreenBounds("caffeine");
      const leftRect = document.querySelector(".left-panel")?.getBoundingClientRect();
      const rightRect = document.querySelector(".right-panel")?.getBoundingClientRect();
      const topRect = document.querySelector(".top-bar")?.getBoundingClientRect();
      const bottomRect = document.querySelector(".bottom-dock")?.getBoundingClientRect();
      if (!molBounds || !leftRect || !rightRect || !topRect || !bottomRect) return null;
      return {
        molBounds,
        clearLeft: molBounds.minX >= leftRect.right - 8,
        clearRight: molBounds.maxX <= rightRect.left + 8,
        clearTop: molBounds.minY >= topRect.bottom - 8,
        clearBottom: molBounds.maxY <= bottomRect.top + 8,
      };
    });
    check(
      Boolean(
        hudOcclusion &&
          hudOcclusion.clearLeft &&
          hudOcclusion.clearRight &&
          hudOcclusion.clearTop &&
          hudOcclusion.clearBottom
      ),
      "Default 3D molecule sits inside unobstructed clear viewport center",
      hudOcclusion
        ? `X=[${Math.round(hudOcclusion.molBounds.minX)}..${Math.round(hudOcclusion.molBounds.maxX)}], Y=[${Math.round(hudOcclusion.molBounds.minY)}..${Math.round(hudOcclusion.molBounds.maxY)}]`
        : "missing bounds"
    );

    await saveVerifiedScreenshot(page, "01_caffeine_ball_and_stick.png");

    console.log("\n[2/7] Verifying Hydrogen visibility toggle & Atom Labels...");
    await page.click('[data-testid="toggle-hydrogens"]');
    await waitSettle(page, 250);
    const noHState = await page.evaluate(() => window.__MOL_LAB_DEBUG__?.getState());
    check(noHState?.visibleAtomCount === 14, "Hiding hydrogens removes exactly 10 H atoms in Caffeine", `visible=${noHState?.visibleAtomCount}`);

    await page.click('[data-testid="toggle-hydrogens"]');
    await waitSettle(page, 250);
    const withHState = await page.evaluate(() => window.__MOL_LAB_DEBUG__?.getState());
    check(withHState?.visibleAtomCount === 24, "Restoring hydrogens brings back all 24 atoms", `visible=${withHState?.visibleAtomCount}`);

    console.log("\n[3/7] Verifying real 3D WebGL raycasting click & Caffeine C2-O1 bond length measurement...");
    await page.click('[data-testid="toggle-labels"]');
    await page.click('[data-testid="cam-front"]');
    await waitSettle(page, 680);

    await clickAtomIn3D(page, "caffeine", "O1");
    const pickedO1 = await page.evaluate(() => window.__MOL_LAB_DEBUG__?.getState()?.selectedAtom);
    const inspectorText = await page.textContent('[data-testid="selected-atom-id"]');
    check(
      pickedO1?.moleculeId === "caffeine" && pickedO1?.atomId === "O1" && inspectorText?.trim() === "O1",
      "Real WebGL canvas click raycasts Caffeine O1 and updates Atom Inspector",
      `picked=${pickedO1?.atomId}, ui=${inspectorText?.trim()}`
    );

    await page.click('[data-testid="tool-distance"]');
    await waitSettle(page, 180);
    await clickAtomIn3D(page, "caffeine", "C2");
    await clickAtomIn3D(page, "caffeine", "O1");
    await waitSettle(page, 300);

    const distMeasurements = await page.evaluate(
      () => window.__MOL_LAB_DEBUG__?.getState()?.measurements ?? []
    );
    const c2o1 = distMeasurements.find(
      (m) => m.type === "distance" && m.moleculeId === "caffeine"
    );
    const measurePanelText = await page.textContent('[data-testid="measurement-panel"]');
    check(
      Boolean(c2o1 && Math.abs(c2o1.value - 1.2347) <= 0.01 && measurePanelText?.includes("1.23 Å")),
      "2-point distance measurement C2-O1 matches ground truth 1.2347 Å (±0.01 Å)",
      c2o1 ? `measured=${c2o1.value.toFixed(4)} Å (UI: 1.23 Å)` : "no measurement"
    );

    await saveVerifiedScreenshot(page, "02_caffeine_distance_measure.png");

    await page.click('[data-testid="btn-clear-measurements"]');
    await page.click('[data-testid="toggle-labels"]');
    await waitSettle(page, 200);

    console.log("\n[4/7] Verifying Aspirin view & 3-point benzene ring bond angle (C4-C5-C6)...");
    await page.click('[data-testid="view-aspirin"]');
    await waitSettle(page, 600);

    const aspirinState = await page.evaluate(() => window.__MOL_LAB_DEBUG__?.getState());
    check(aspirinState?.visibleAtomCount === 21, "Aspirin renders all 21 atoms", `visible=${aspirinState?.visibleAtomCount}`);

    const sampleAspirinBs = await sampleCanvasMetrics(page);
    const diffCafAsp = computeMeanLumaDiff(sampleCaffeine, sampleAspirinBs);
    check(diffCafAsp > 1.2, "Switching Caffeine -> Aspirin changes rendered WebGL pixels", `meanDiff=${diffCafAsp.toFixed(2)}`);

    await page.click('[data-testid="cam-front"]');
    await waitSettle(page, 680);
    await page.click('[data-testid="tool-angle"]');
    await waitSettle(page, 180);

    await clickAtomIn3D(page, "aspirin", "C4");
    await clickAtomIn3D(page, "aspirin", "C5");
    await clickAtomIn3D(page, "aspirin", "C6");
    await waitSettle(page, 320);

    const angMeasurements = await page.evaluate(
      () => window.__MOL_LAB_DEBUG__?.getState()?.measurements ?? []
    );
    const c456 = angMeasurements.find(
      (m) => m.type === "angle" && m.moleculeId === "aspirin"
    );
    const angPanelText = await page.textContent('[data-testid="measurement-panel"]');
    check(
      Boolean(c456 && Math.abs(c456.value - 119.96) <= 0.2 && angPanelText?.includes("120.0°")),
      "3-point bond angle measurement C4-C5-C6 matches ground truth 119.96° (±0.2°)",
      c456 ? `measured=${c456.value.toFixed(2)}° (UI: 120.0°)` : "no measurement"
    );

    await saveVerifiedScreenshot(page, "03_aspirin_angle_measure.png");

    await page.click('[data-testid="btn-clear-measurements"]');
    await page.click('[data-testid="tool-inspect"]');
    await page.click('[data-testid="cam-default"]');
    await waitSettle(page, 650);

    console.log("\n[5/7] Verifying Functional Group highlight & CPK / Stick render modes...");
    await page.click('[data-testid="fg-aspirin-carboxyl"]');
    await waitSettle(page, 220);
    const fgState = await page.evaluate(() => window.__MOL_LAB_DEBUG__?.getState()?.highlightedGroup);
    check(
      fgState?.moleculeId === "aspirin" && fgState?.groupId === "carboxyl",
      "Functional group chip highlights Aspirin carboxyl group"
    );
    await page.click('[data-testid="fg-aspirin-carboxyl"]');
    await waitSettle(page, 220);

    await page.click('[data-testid="mode-space_filling"]');
    await waitSettle(page, 650);
    const cpkState = await page.evaluate(() => window.__MOL_LAB_DEBUG__?.getState());
    const sampleCpk = await sampleCanvasMetrics(page);
    const diffBsCpk = computeMeanLumaDiff(sampleAspirinBs, sampleCpk);
    check(
      cpkState?.visibleBondMeshCount === 0 &&
        sampleCpk.fgRatio > sampleAspirinBs.fgRatio &&
        diffBsCpk > 2.0,
      "CPK Space-Filling hides bond cylinders and expands vdW volume",
      `bonds=${cpkState?.visibleBondMeshCount}, fg=${(sampleCpk.fgRatio * 100).toFixed(1)}% vs ${(sampleAspirinBs.fgRatio * 100).toFixed(1)}%`
    );
    await saveVerifiedScreenshot(page, "04_aspirin_cpk_space_filling.png");

    await page.click('[data-testid="mode-stick"]');
    await waitSettle(page, 650);
    const stickState = await page.evaluate(() => window.__MOL_LAB_DEBUG__?.getState());
    const sampleStick = await sampleCanvasMetrics(page);
    const diffCpkStick = computeMeanLumaDiff(sampleCpk, sampleStick);
    check(
      stickState?.visibleBondMeshCount > 0 && diffCpkStick > 2.0,
      "Stick / Skeletal mode renders smooth covalent skeleton & ring planes",
      `bondMeshes=${stickState?.visibleBondMeshCount}, meanDiffVsCpk=${diffCpkStick.toFixed(2)}`
    );
    await saveVerifiedScreenshot(page, "05_aspirin_stick_skeletal.png");

    await page.click('[data-testid="mode-ball_and_stick"]');
    await waitSettle(page, 350);

    console.log("\n[6/7] Verifying Side-by-Side Comparison, Left Panel Fit, Auto-Rotate, and PNG Export...");
    await page.click('[data-testid="view-compare"]');
    await waitSettle(page, 650);

    const compareState = await page.evaluate(() => window.__MOL_LAB_DEBUG__?.getState());
    const compareText = await page.textContent('[data-testid="compare-card"]');
    check(
      compareState?.visibleAtomCount === 45 &&
        compareState?.selectedAtom === null &&
        compareText?.includes("194.19") &&
        compareText?.includes("180.16"),
      "Side-by-Side renders all 45 atoms (24+21), clears focus bias, and displays comparison table",
      `visibleAtoms=${compareState?.visibleAtomCount}`
    );

    const cpkLegendFits = await page.evaluate(() => {
      const panel = document.querySelector(".left-panel")?.getBoundingClientRect();
      const legend = document.querySelector('[data-testid="cpk-legend-card"]')?.getBoundingClientRect();
      if (!panel || !legend) return null;
      return {
        fits: legend.bottom <= panel.bottom + 2,
        legendBottom: Math.round(legend.bottom),
        panelBottom: Math.round(panel.bottom),
      };
    });
    check(
      Boolean(cpkLegendFits?.fits),
      "Side-by-Side Left Panel fits CPK Legend completely without bottom clipping at 1440x900",
      cpkLegendFits
        ? `legendBottom=${cpkLegendFits.legendBottom} <= panelBottom=${cpkLegendFits.panelBottom}`
        : "missing"
    );

    const compareSeparation = await page.evaluate(() => {
      const cBounds = window.__MOL_LAB_DEBUG__?.getMoleculeScreenBounds("caffeine");
      const aBounds = window.__MOL_LAB_DEBUG__?.getMoleculeScreenBounds("aspirin");
      if (!cBounds || !aBounds) return null;
      return { cBounds, aBounds, separated: cBounds.maxX < aBounds.minX };
    });
    check(
      Boolean(compareSeparation?.separated),
      "Side-by-Side Caffeine and Aspirin are cleanly separated horizontally without overlap",
      compareSeparation
        ? `caffeineMaxX=${Math.round(compareSeparation.cBounds.maxX)} < aspirinMinX=${Math.round(compareSeparation.aBounds.minX)}`
        : "missing"
    );

    await saveVerifiedScreenshot(page, "06_side_by_side_compare.png");

    await page.click('[data-testid="mode-space_filling"]');
    await waitSettle(page, 650);
    await saveVerifiedScreenshot(page, "07_side_by_side_cpk.png");
    await page.click('[data-testid="mode-ball_and_stick"]');
    await waitSettle(page, 650);

    // Auto-rotate motion check (both 3D camera orbit displacement and canvas pixel diff)
    const camBefore = await page.evaluate(() => window.__MOL_LAB_DEBUG__?.getCameraPosition());
    const beforeRot = await sampleCanvasMetrics(page);
    await page.click('[data-testid="toggle-autorotate"]');
    await waitSettle(page, 1100);
    const camAfter = await page.evaluate(() => window.__MOL_LAB_DEBUG__?.getCameraPosition());
    const afterRot = await sampleCanvasMetrics(page);
    const rotDiff = computeMeanLumaDiff(beforeRot, afterRot);
    const camMove =
      camBefore && camAfter
        ? Math.hypot(
            camAfter.x - camBefore.x,
            camAfter.y - camBefore.y,
            camAfter.z - camBefore.z
          )
        : 0;
    await page.click('[data-testid="toggle-autorotate"]');
    check(
      camMove > 0.4 && rotDiff > 0.12,
      "Auto-rotate smoothly orbits WebGL camera and animates scene",
      `camDelta=${camMove.toFixed(2)} Å, pixelDiff=${rotDiff.toFixed(2)}`
    );

    // WebGL PNG export check
    const downloadPromise = page.waitForEvent("download", { timeout: 5000 }).catch(() => null);
    await page.click('[data-testid="btn-export-png"]');
    await waitSettle(page, 300);
    const download = await downloadPromise;
    const exportInfo = await page.evaluate(
      () => window.__MOL_LAB_DEBUG__?.getState()?.lastExportedPng ?? null
    );
    check(
      Boolean(
        exportInfo &&
          exportInfo.width === 1440 &&
          exportInfo.height === 900 &&
          exportInfo.byteLength > 20000
      ),
      "WebGL PNG screenshot export generates valid non-blank PNG payload",
      exportInfo
        ? `${exportInfo.filename} (${exportInfo.width}x${exportInfo.height}, ${(exportInfo.byteLength / 1024).toFixed(1)} KB, download=${Boolean(download)})`
        : "missing export"
    );

    console.log("\n[7/7] Checking zero console errors, zero page errors, and 100% offline purity...");
    check(consoleErrors.length === 0, "Zero browser console errors", consoleErrors.join(" | "));
    check(pageErrors.length === 0, "Zero uncaught page exceptions", pageErrors.join(" | "));
    check(
      externalRequests.length === 0,
      "Zero external CDN / network requests (100% offline verified)",
      externalRequests.join(", ")
    );
  } finally {
    if (browser) await browser.close();
    server.close();
  }

  console.log("\n------------------------------------------------------------------------");
  console.log(`  PASSED: ${passCount}`);
  console.log(`  FAILED: ${failCount}`);
  if (failures.length > 0) {
    console.error("\nFailed checks:");
    for (const f of failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log("  STATUS: ALL PLAYWRIGHT WEBGL E2E ASSERTIONS PASSED!");
  console.log("========================================================================");
}

main().catch((err) => {
  console.error("Fatal error in verify_app.mjs:", err);
  process.exit(1);
});
