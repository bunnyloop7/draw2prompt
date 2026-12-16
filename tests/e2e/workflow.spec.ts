import { expect, test, type Page, type TestInfo } from "@playwright/test";

declare global {
  interface Window { bridge: any }
}

const harness = "http://127.0.0.1:4173";
const desktop = "http://127.0.0.1:4174";
const calls = (page: Page) => page.evaluate(() => window.bridge.calls as string[]);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const stage = (page: Page) => page.locator("#stageCanvas");

async function assertBlocked(page: Page, b: "mode1" | "mode2") {
  const select = page.locator("[name=default_enter_backend]");
  await expect(select.locator("option[value=" + b + "]")).toHaveJSProperty("disabled", true);
  const before = (await calls(page)).filter(c => c === "save_settings").length;
  await select.evaluate((el: HTMLSelectElement, value) => {
    el.value = value;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }, b);
  await expect(page.getByRole("alert")).toContainText("APPROVAL_REQUIRED");
  await expect(select).toHaveValue("mode0");
  expect((await calls(page)).filter(c => c === "save_settings")).toHaveLength(before);
}

const geometry = (page: Page) => page.locator("#jsonPreview").evaluate(node => JSON.parse(node.textContent!));
const capture = (page: Page, info: TestInfo, name: string) => page.screenshot({ path: info.outputPath(name + ".png") });

async function start(page: Page, query = "") {
  await page.goto(desktop + "/e2e/?test=1" + query);
  if (query.includes("overlay")) await expect.poll(() => calls(page)).toContain("overlay_attach");
  else await expect(page.locator("#profileSelect")).toBeVisible();
}

type Point = [number, number];
async function draw(page: Page, ...points: Point[]) {
  const box = await stage(page).boundingBox();
  const [w,h] = await stage(page).evaluate((c: HTMLCanvasElement) => [c.width, c.height]);
  const move = ([x,y]: Point) => page.mouse.move(box!.x + x * box!.width / w, box!.y + y * box!.height / h);
  await move(points[0]);
  await page.mouse.down();
  for (const point of points.slice(1)) await move(point);
  await page.mouse.up();
}
async function click(page: Page, x: number, y: number, double = false) {
  const box = await stage(page).boundingBox();
  const [w,h] = await stage(page).evaluate((c: HTMLCanvasElement) => [c.width, c.height]);
  await page.mouse.click(box!.x + x * box!.width / w, box!.y + y * box!.height / h, { clickCount: double ? 2 : 1 });
}
async function pixel(page: Page, x: number, y: number) {
  return stage(page).evaluate((c: HTMLCanvasElement, [x,y]) => Array.from(c.getContext("2d")!.getImageData(x, y, 1, 1).data), [x,y]);
}
async function pngPixel(page: Page, field: string, x: number, y: number) {
  return page.evaluate(async ({ field, x, y }) => {
    const a = window.bridge.data;
    const data = field === "request" ? a.request.png_bytes : a.pngBytes;
    const bmp = await createImageBitmap(new Blob([Uint8Array.from(data)], { type: "image/png" }));
    const canvas = document.createElement("canvas");
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(bmp, 0, 0);
    const result = [bmp.width, bmp.height, ...ctx.getImageData(x, y, 1, 1).data];
    bmp.close();
    return result;
  }, { field, x, y });
}
async function memo(page: Page) {
  const input = page.locator("#shapeMemo");
  await input.fill("한글 메모");
  for (const init of [{ isComposing: true }, { keyCode: 229 }]) {
    await input.dispatchEvent("keydown", { key: "Enter", code: "Enter", ctrlKey: true, ...init });
    await expect(input).toBeFocused();
  }
  await input.press("Enter");
  await expect(input).toBeHidden();
}
async function lasso(page: Page, x: number, y: number) {
  await draw(page, [x,y],[x+60,y],[x+60,y+90],[x+150,y+90],[x+150,y+150],[x,y+150],[x,y],[x+3,y]);
  await expect(button(page, "Release snap")).toBeVisible();
  const snapped = (await geometry(page)).shapes[0];
  expect(snapped.kind).toBe("lasso");
  await button(page, "Release snap").click();
  const released = (await geometry(page)).shapes[0];
  expect(released.points).not.toEqual(snapped.points);
  await page.keyboard.press("Control+z");
  expect((await geometry(page)).shapes[0].points).toEqual(snapped.points);
  await page.keyboard.press("Control+Shift+z");
  expect((await geometry(page)).shapes[0].points).toEqual(released.points);
  await page.keyboard.press("Control+z");
}

test("harness · crop, Sobel, IME, immutable links, redaction export and locales", async ({ page }, info) => {
  await page.goto(harness);
  await expect(page.locator("#topbarLangSelect")).toHaveValue("en");
  await expect(page.locator("#cropHint")).toBeVisible();
  await draw(page, [50,30],[1180,680]);
  expect((await geometry(page)).frame.crop_px[2]).toBeCloseTo(1130,-1);
  await page.locator("#captureModeSelect").selectOption("fullscreen");
  await lasso(page, 84, 170);
  await page.keyboard.press("m");
  await memo(page);
  await draw(page, [560,400],[920,420]);
  await page.locator('[data-link="from"]').click();
  await click(page, 111, 215);
  expect((await geometry(page)).shapes[1]).toMatchObject({ from_ids: ["s1"], target_source: "user" });
  await page.locator('[data-link="to"]').click();
  await click(page, 111, 215);
  expect((await geometry(page)).shapes[1].to_ids).toEqual(["s1"]);
  await click(page, 110, 213, true);
  await expect(page.locator("#shapeMemo")).toHaveValue("한글 메모");
  await page.locator("#shapeMemo").press("Escape");
  await page.locator("#globalMemoInput").fill("Move fox  right ");
  await page.locator("#globalMemoInput").dispatchEvent("keydown", {
    key: "Enter", code: "Enter", ctrlKey: true, isComposing: true
  });
  await expect(page.locator("#globalMemoInput")).toBeFocused();
  await page.locator("#globalMemoInput").press("Enter");
  await expect(page.locator("#globalMemoInput")).toHaveValue("Move fox  right ");
  expect((await geometry(page)).global_memo).toBe("Move fox  right");
  await page.keyboard.press("r");
  await draw(page, [865,15],[1260,95]);
  expect(await pixel(page, 950,50)).toEqual([11,15,25,255]);
  expect((await geometry(page)).redactions).toHaveLength(1);
  await capture(page, info, "harness");
  const download = page.waitForEvent("download");
  await page.locator("#downloadPngBtn").click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.png$/);
  await page.locator("#fileInput").setInputFiles((await file.path())!);
  await expect.poll(async () => (await geometry(page)).shapes.length).toBe(0);
  expect(await pixel(page, 950,50)).toEqual([11,15,25,255]);
  for (const lang of ["zh","ja","ko","en"]) {
    await page.locator("#topbarLangSelect").selectOption(lang);
    await expect(page.locator("html")).toHaveAttribute("lang",lang);
    await expect(page.locator("#promptPreview")).toContainText("] " + lang);
  }
  await page.reload();
  await expect(page.locator("#captureModeSelect")).toHaveValue("fullscreen");
});

test("desktop · region, current mode on event, IME, snap, session reopen and recopy", async ({ page }, info) => {
  await start(page);
  await capture(page, info, "home");
  await button(page,"Screen Capture").click();
  await draw(page, [20,20],[600,330]);
  expect((await geometry(page)).frame.crop_px).toEqual([20,20,580,310]);
  await page.locator("#captureModeSelect").selectOption("fullscreen");
  await expect(stage(page)).toHaveAttribute("width","640");
  await page.evaluate(() => window.bridge.trigger());
  await expect.poll(async () => (await calls(page)).filter(c => c === "start_monitor_capture").length).toBe(2);
  await expect(page.locator("#cropHint")).toBeHidden();
  await lasso(page, 184, 70);
  await page.keyboard.press("m");
  await memo(page);
  expect(await calls(page)).not.toContain("commit_mode0_copy");
  await page.locator("#globalMemoInput").fill("Keep  spaces ");
  await page.locator("#globalMemoInput").press("Enter");
  await capture(page, info, "editor");
  await page.keyboard.press("Escape");
  await page.getByRole("button",{name:/Reopen session/}).click();
  await expect(page.locator("#globalMemoInput")).toHaveValue("Keep  spaces ");
  expect((await geometry(page)).shapes[0].memo).toBe("한글 메모");
  await page.keyboard.press("Control+z");
  await expect(page.locator("#globalMemoInput")).toHaveValue("");
  await page.keyboard.press("Control+y");
  await page.keyboard.press("Enter");
  await expect(button(page,"Recopy PNG")).toBeVisible();
  await button(page,"Recopy PNG").click();
  await expect.poll(() => calls(page)).toContain("recopy_last_result");
  expect(await page.evaluate(() => window.bridge.data.asImage)).toBe(true);
});

test("overlay · attach, window clip, pixel bake, clear and fresh handoff", async ({ page }, info) => {
  await start(page, "&overlay&mode=window");
  await expect(stage(page)).toHaveCount(0);
  await page.evaluate(() => window.bridge.prepare());
  await expect.poll(() => page.evaluate(() => window.bridge.ready)).toEqual(["frame0:frame_decoded","frame0:composited"]);
  await expect(button(page,"Settings")).toHaveCount(0);
  await capture(page, info, "select");
  await click(page, 156,180);
  await expect(stage(page)).toHaveAttribute("width","400");
  await page.keyboard.press("r");
  await draw(page, [20,20],[120,120]);
  await page.keyboard.press("Enter");
  await expect.poll(() => calls(page)).toContain("overlay_report_cleared");
  await expect(stage(page)).toHaveCount(0);
  expect(await pngPixel(page, "local", 75, 75)).toEqual([400,260,11,15,25,255]);
  await page.evaluate(() => window.bridge.prepare("next"));
  await page.locator("#captureModeSelect").selectOption("fullscreen");
  await expect.poll(() => calls(page)).toContain("overlay_set_capture_mode");
  await draw(page,[120,120],[320,240]);
  await page.keyboard.press("e");
  await expect.poll(() => calls(page)).toContain("overlay_open_editor");
  const handoff = await page.evaluate(() => window.bridge.handoff());
  expect(JSON.parse(handoff).session.shapes).toHaveLength(1);
  expect(await calls(page)).not.toContain("save_settings");
  const main = await page.context().newPage();
  await start(main);
  await main.evaluate(state => window.bridge.take(state), handoff);
  await expect.poll(() => calls(main)).toContain("take_editor_handoff");
  await expect(main.locator("#shapeList button")).toHaveCount(1);
  await main.keyboard.press("Control+z");
  await expect(main.locator("#shapeList button")).toHaveCount(0);
});

async function settingsPage(page: Page, section: string) {
  await button(page, "Settings").click();
  await button(page, section).click();
}
async function doctor(page: Page, host: boolean) {
  await button(page,"Free diagnosis").click();
  await expect(button(page,"Review live doctor")).toBeEnabled();
  expect((await calls(page)).filter(x => x === "run_doctor_live")).toHaveLength(0);
  await button(page,"Review live doctor").click();
  const notice = page.getByRole("group", { name: "Review live doctor" });
  await expect(notice).toContainText("subscription quota");
  expect(await calls(page)).not.toContain("run_doctor_live");
  await button(page,"Approve one live call").click();
  await expect(page.locator(".gates")).toContainText("Verified");
  const c = await calls(page);
  expect(c.filter(x => x === "run_doctor_live")).toHaveLength(1);
  expect(c.indexOf("request_doctor_approval")).toBeGreaterThan(c.indexOf(host ? "diagnose_cli_fast" : "diagnose_mode1_fast"));
  expect(c.indexOf("run_doctor_live")).toBeGreaterThan(c.indexOf("request_doctor_approval"));
  expect(c).not.toContain("record_provider_consent");
}
async function consent(page: Page) {
  await button(page,"Preview transfer").click();
  await expect(page.locator(".preview img")).toBeVisible();
  await expect(page.locator(".preview pre")).not.toContainText("__TEMP_PNG_PATH__");
  await expect(button(page,"Allow transfers to this model")).toBeEnabled();
  await button(page,"Allow transfers to this model").click();
  await expect(button(page,"Revoke consent")).toBeVisible();
}

test("Mode 1 · credentials stay out of settings and a cancelled doctor never runs", async ({page}) => {
  await start(page);
  await settingsPage(page, "Mode 1 · API");
  const key = page.locator("input[type=password]");
  await page.locator(".config select").selectOption("anthropic");
  await page.locator("input[name=endpoint_url]").fill("https://fixture.invalid/v1/messages");
  await page.locator("input[name=model_id]").fill("--invalid");
  await expect(button(page, "Save")).toBeDisabled();
  await page.locator("input[name=model_id]").fill("vision-demo");
  await page.locator("fieldset input[type=checkbox]").uncheck();
  await expect(key).toBeDisabled();
  await button(page, "Save").click();
  await key.fill("placeholder-for-mock-only");
  await button(page, "Save to Keychain").click();
  await expect.poll(() => calls(page)).toContain("save_mode1_api_key");
  await expect(key).toHaveValue("");
  const saved = await page.evaluate(() => window.bridge.settings);
  expect(saved.mode1).toMatchObject({ provider_kind: "anthropic", model_id: "vision-demo",
    endpoint_url: "https://fixture.invalid/v1/messages", is_local_server: false });
  expect(JSON.stringify(saved)).not.toContain("placeholder-for-mock-only");
  await expect(page.locator("body")).not.toContainText("placeholder-for-mock-only");
  await button(page, "Free diagnosis").click();
  await button(page, "Review live doctor").click();
  await button(page, "Cancel").click();
  await expect(button(page, "Approve one live call")).toHaveCount(0);
  expect(await calls(page)).not.toContain("run_doctor_live");
  await button(page, "Delete saved key").click();
  expect(await calls(page)).not.toContain("clear_mode1_api_key");
  await button(page, "Delete saved key ?").click();
  await expect.poll(() => calls(page)).toContain("clear_mode1_api_key");
});

test("Mode 1 · sequential approval, real canvas export, gate, conflict review and explicit copy", async ({ page }, info) => {
  await start(page, "&mode=fullscreen");
  await button(page,"Screen Capture").click();
  await page.keyboard.press("r");
  await draw(page,[260,90],[390,160]);
  await settingsPage(page,"Mode 1 · API");
  await expect(button(page,"Review live doctor")).toBeDisabled();
  await doctor(page, false);
  await button(page,"Settings").click();
  await assertBlocked(page, "mode1");
  await button(page,"Mode 1 · API").click();
  await consent(page);
  expect(await pngPixel(page,"preview",290,120)).toEqual([640,360,11,15,25,255]);
  await capture(page, info, "consent");
  await button(page,"Settings").click();
  await page.locator('[name=default_enter_backend]').selectOption("mode1");
  await expect(page.locator("#statusPill")).toContainText("vision");
  await button(page,"Editor").click();
  await page.keyboard.press("Enter");
  await expect(page.locator(".analysis")).toContainText("2.2 / 30 s");
  await expect(page.locator("#statusPill")).toContainText("Analyzing");
  const { request, defaultEnter } = await page.evaluate(() => window.bridge.data);
  expect(defaultEnter).toBe(true);
  expect(request.external_text).not.toContain("__TEMP_PNG_PATH__");
  expect(request.external_text).not.toContain("[Reference Image]");
  expect(request.mode0_text).toContain("__TEMP_PNG_PATH__");
  expect(await pngPixel(page,"request",290,120)).toEqual([640,360,11,15,25,255]);
  await page.evaluate(() => window.bridge.finish(true));
  await expect(page.getByRole("alert")).toContainText("CLIPBOARD_CONFLICT");
  await expect(page.locator("#statusPill")).toContainText("Review before copying");
  await expect(page.locator("#analysisPreview")).toContainText("Model interpretation");
  await page.keyboard.press("Enter");
  await draw(page,[25,50],[120,140]);
  expect((await geometry(page)).redactions).toHaveLength(1);
  expect((await calls(page)).filter(c => c === "start_background_analysis")).toHaveLength(1);
  expect(await calls(page)).not.toContain("copy_analysis_result");
  await capture(page, info, "conflict");
  await page.locator(".analysis button.primary").click();
  await expect.poll(() => calls(page)).toContain("copy_analysis_result");
});

test("Mode 2 · five hosts, Unsupported gate and explicit Experimental analysis", async ({ page }, info) => {
  await start(page, "&mode=fullscreen");
  await button(page,"Open Clipboard").click();
  await settingsPage(page,"Mode 2 · CLI");
  const cli = page.locator("[name=active_cli]");
  await expect(cli.locator("option")).toHaveCount(5);
  for (const id of ["codex","antigravity","opencode","kiro"]) {
    await cli.selectOption(id);
    await expect(page.locator(".gates")).toContainText("Unsupported");
    await expect(button(page,"Review live doctor")).toBeDisabled();
    await expect(button(page,"Preview transfer")).toBeDisabled();
  }
  await cli.selectOption("claude_code");
  await page.locator("[name=model_id]").fill("demo-2");
  await button(page,"Save").click();
  await doctor(page, true);
  await consent(page);
  await capture(page, info, "cli");
  await button(page,"Settings").click();
  await assertBlocked(page, "mode2");
  await button(page,"Mode 2 · CLI").click();
  await button(page,"Preview transfer").click();
  await page.getByRole("button",{ name:/Run once/ }).click();
  await expect(page.locator(".analysis")).toContainText("Analyzing");
  expect(await page.evaluate(() => window.bridge.data.request.host)).toBe("claude_code");
  expect(await page.evaluate(() => window.bridge.data.defaultEnter)).toBe(false);
  await page.evaluate(() => window.bridge.finish());
  await expect(page.locator("#analysisPreview")).toBeVisible();
  expect(await calls(page)).not.toContain("copy_analysis_result");
  await button(page,"Copy with Mode 0").click();
  await expect.poll(() => calls(page)).toContain("commit_mode0_copy");
});

test("analysis · cancellation and timeout preserve work, Shift+Enter copies Mode 0", async ({ page }) => {
  await start(page, "&mode=fullscreen&backend=mode1&verified");
  await button(page,"Screen Capture").click();
  await draw(page,[40,80],[250,90]);
  await page.keyboard.press("Enter");
  await page.locator(".analysis button").click();
  await expect(page.getByRole("alert")).toContainText("PROVIDER_CANCELLED");
  await expect(page.locator("#shapeList button")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(page.locator(".analysis")).toContainText("Analyzing");
  await page.evaluate(() => window.bridge.finish(false, "PROVIDER_TIMEOUT"));
  await expect(page.getByRole("alert")).toContainText("PROVIDER_TIMEOUT");
  await expect(page.locator("body")).not.toContainText("sensitive detail");
  await page.keyboard.press("Shift+Enter");
  await expect.poll(() => calls(page)).toContain("commit_mode0_copy");
  expect(await page.evaluate(() => window.bridge.data.copyMode)).toBe("text");
  expect((await calls(page)).filter(c => c === "start_background_analysis")).toHaveLength(2);
});

test("each gate independently blocks a stale default even if eligibility flags are stale", async ({ page }) => {
  await start(page, "&mode=fullscreen&backend=mode1&verified");
  const status = page.locator("#statusPill");
  await expect(status).toContainText("vision");
  for (const override of [
    { adapter_support: "experimental" }, { connection_status: "binary_found" },
    { consent_valid: false }, { fingerprint_valid: false }, { can_run_manually: false }
  ]) {
    await page.evaluate(patch => {
      Object.assign(window.bridge.gates[0], { adapter_support: "supported", connection_status: "verified",
        consent_valid: true, fingerprint_valid: true, can_run_manually: true, eligible_default_enter: true }, patch);
    }, override);
    await button(page,"Screen Capture").click();
    await expect(stage(page)).toBeVisible();
    await expect(status).toContainText("OFF");
    await page.keyboard.press("Enter");
    await expect(stage(page)).toHaveCount(0);
  }
  expect((await calls(page)).filter(c => c === "commit_mode0_copy")).toHaveLength(5);
  expect(await calls(page)).not.toContain("start_background_analysis");
});

test("invalid stored default, 4-language errors, shortcuts and OS actions", async ({ page }, info) => {
  await start(page, "&backend=mode1&mode=fullscreen");
  await expect(page.locator("#statusPill")).toContainText("OFF");
  await button(page,"Screen Capture").click();
  await page.keyboard.press("Enter");
  await expect.poll(() => calls(page)).toContain("commit_mode0_copy");
  expect(await calls(page)).not.toContain("start_background_analysis");
  const seen = new Set();
  await page.setViewportSize({ width: 880, height: 660 });
  for (const lang of ["zh","ja","ko","en"]) {
    await page.locator("#topbarLangSelect").selectOption(lang);
    await expect(page.locator("html")).toHaveAttribute("lang",lang);
    await page.evaluate(() => window.bridge.error("HOTKEY_CONFLICT"));
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("HOTKEY_CONFLICT");
    await expect(alert).not.toContainText("sensitive detail");
    await expect(page.locator("#statusPill")).toContainText("OFF");
    for (const node of await page.locator("#statusPill > *").all()) {
      await expect(node).toBeInViewport({ ratio: 1 });
    }
    if (lang === "ko") await capture(page, info, "ko-error");
    seen.add(await alert.textContent());
    await alert.locator("button").click();
  }
  expect(seen.size).toBe(4);
  await settingsPage(page, "Shortcuts");
  await page.locator("input[name=edit_selected_memo]").fill("KeyR");
  await expect(button(page,"Save")).toBeDisabled();
  await page.locator("input[name=edit_selected_memo]").fill("KeyN");
  await button(page,"Save").click();
  await page.getByLabel("Global capture shortcut").fill("Control+Shift+Alt+V");
  await button(page,"Apply Shortcut").click();
  await expect.poll(() => calls(page)).toContain("update_global_shortcut");
  await button(page,"Settings").click();
  await page.getByLabel("Launch at login").check();
  await button(page,"Check for updates").click();
  await expect(page.getByRole("status")).toContainText("1.1.0");
  await page.getByLabel("Execution policy").selectOption("fast_proceed");
  await button(page,"Editor").click();
  await button(page,"Screen Capture").click();
  await draw(page,[60,130],[210,100]);
  await page.keyboard.press("n");
  await memo(page);
  await expect(page.locator("#promptPreview")).toContainText("한글 메모");
  expect(await page.evaluate(() => window.bridge.settings.execution_policy)).toBe("fast_proceed");
  expect(await calls(page)).toContain("set_launch_on_startup");
});

test("overlay analysis intent closes the overlay and submits once via main", async ({ page }) => {
  const query = "&verified&mode=fullscreen&backend=mode1";
  await start(page, "&overlay" + query);
  await page.evaluate(() => window.bridge.prepare());
  await expect(stage(page)).toBeVisible();
  await draw(page,[32,100],[250,240]);
  await page.keyboard.press("Enter");
  await expect(stage(page)).toHaveCount(0);
  const state = await page.evaluate(() => window.bridge.handoff());
  expect(await calls(page)).not.toContain("start_background_analysis");
  const main = await page.context().newPage();
  await start(main, query);
  await main.evaluate(data => window.bridge.take(data), state);
  await expect(main.locator(".analysis")).toContainText("Analyzing");
  await main.evaluate(() => window.bridge.finish());
  await expect(main.locator("#analysisPreview")).toBeVisible();
  await main.evaluate(() => window.bridge.replayProgress());
  await expect(main.locator("#statusPill")).toContainText("Review before copying");
  expect((await calls(main)).filter(c => c === "start_background_analysis")).toHaveLength(1);
  await main.keyboard.press("Shift+Enter");
  await expect.poll(() => calls(main)).toContain("commit_mode0_copy");
  expect(await calls(main)).not.toContain("copy_analysis_result");
});

test("pixel snapshots · same crop and mask in browser and desktop", async ({page}) => {
  await page.goto(harness);
  const base64 = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 320; c.height = 180;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#329678"; ctx.fillRect(0,0,320,180);
    ctx.fillStyle = "#e7d6a8"; ctx.fillRect(180,0,140,180);
    return c.toDataURL().split(",")[1];
  });
  await page.locator("#fileInput").setInputFiles({ name: "fixture.png", mimeType: "image/png", buffer: Buffer.from(base64,"base64") });
  await expect(stage(page)).toHaveAttribute("width","320");
  await page.keyboard.press("Enter");
  await expect(page.locator("#cropHint")).toHaveCount(0);
  for (const app of ["browser","desktop"]) {
    if (app === "desktop") {
      await start(page);
      await button(page,"Screen Capture").click();
      await draw(page,[0,0],[320,180]);
    }
    await page.keyboard.press("r");
    await draw(page,[80,40],[240,140]);
    await click(page,40,80);
    await expect(stage(page)).toHaveAttribute("width","320");
    expect(await pixel(page, 120,90)).toEqual([11,15,25,255]);
    // Compare the physical pixels. Element screenshots may include a fractional
    // CSS border pixel when platform fonts change the surrounding toolbar height.
    const png = await stage(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL().split(",")[1]);
    expect(Buffer.from(png, "base64")).toMatchSnapshot(app + "-mask.png", { maxDiffPixels: 0, threshold: 0 });
  }
});
