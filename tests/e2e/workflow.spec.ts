import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { readFile } from "node:fs/promises";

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
    const bytes = data instanceof Uint8Array ? data : Uint8Array.from(data);
    const bmp = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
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

function expectMaskedRgba(rgba: number[]) {
  expect(rgba[3]).toBe(255);
  expect(rgba[0]).toBeLessThanOrEqual(160);
  expect(rgba[1]).toBeLessThanOrEqual(170);
  expect(rgba[2]).toBeLessThanOrEqual(190);
  expect(rgba).not.toEqual([50, 150, 120, 255]);
  expect(rgba).not.toEqual([231, 214, 168, 255]);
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
  expectMaskedRgba(await pixel(page, 950,50));
  expect((await geometry(page)).redactions).toHaveLength(1);
  await capture(page, info, "harness");
  const download = page.waitForEvent("download");
  await page.locator("#downloadPngBtn").click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.png$/);
  await page.locator("#fileInput").setInputFiles((await file.path())!);
  await expect.poll(async () => (await geometry(page)).shapes.length).toBe(0);
  expectMaskedRgba(await pixel(page, 950,50));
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
  const localPx = await pngPixel(page, "local", 75, 75);
  expect(localPx.slice(0, 2)).toEqual([400, 260]);
  expectMaskedRgba(localPx.slice(2));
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
  await expect(page.getByRole("list", { name: "Check details" })).toContainText("red square delivered and named");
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
  const previewPx = await pngPixel(page,"preview",290,120);
  expect(previewPx.slice(0, 2)).toEqual([640, 360]);
  expectMaskedRgba(previewPx.slice(2));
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
  const reqPx = await pngPixel(page,"request",290,120);
  expect(reqPx.slice(0, 2)).toEqual([640, 360]);
  expectMaskedRgba(reqPx.slice(2));
  await page.evaluate(() => window.bridge.finish(true));
  await expect(page.getByRole("alert")).toContainText("CLIPBOARD_CONFLICT");
  await expect(page.locator(".analysis h3")).toHaveText("Clipboard changed during analysis");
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

async function saveKey(page: Page) {
  const field = page.locator("#providerKey");
  const key = "placeholder-for-mock-only";
  await expect(page.locator(".key-title small")).toHaveText("No saved key");
  await field.fill(key);
  await button(page, "Save to Keychain").click();
  await expect(field).toHaveValue("");
  await expect(page.locator(".key-title small")).toHaveText("Key saved");
  expect(await page.evaluate(() => JSON.stringify(window.bridge))).not.toContain(key);
  await expect(page.locator("body")).not.toContainText(key);
}

async function deleteKey(page: Page) {
  await button(page, "Delete saved key").click();
  await expect(page.locator(".key-title small")).toHaveText("Key saved");
  await button(page, "Delete saved key ?").click();
  await expect(page.locator(".key-title small")).toHaveText("No saved key");
}

test("Mode 1 · six preset targets, first-use credentials, catalog tiers and manual IDs", async ({page}, info) => {
  await start(page);
  await settingsPage(page, "Mode 1 · API");
  const preset = page.locator("[name=preset]"), picker = page.locator("[name=model]");
  const model = page.locator("[name=model_id]");
  await expect(preset.locator("option")).toHaveText(["Ollama (local)", "OpenAI", "Google Gemini",
    "Anthropic", "OpenCode Zen", "OpenCode Go"]);
  for (const [id, kind, url, value] of [
    ["ollama", "openai_compatible", "http://127.0.0.1:11434/v1/chat/completions", "ollama-demo"],
    ["openai", "openai_compatible", "https://api.openai.com/v1/chat/completions", "openai-demo"],
    ["gemini", "gemini", "https://generativelanguage.googleapis.com/v1beta", "gemini-demo"],
    ["anthropic", "anthropic", "https://api.anthropic.com/v1/messages", "anthropic-demo"],
    ["opencode", "opencode", "https://opencode.ai/zen/v1/chat/completions", "opencode/vision"],
    ["opencode_go", "opencode_go", "https://opencode.ai/zen/go/v1/chat/completions", "opencode-go/vision"]
  ]) {
    await preset.selectOption(id);
    await expect(page.locator("[name=endpoint_url]")).toHaveValue(url);
    await expect(page.locator("fieldset input[type=checkbox]")).toBeChecked({ checked: id === "ollama" });
    await expect(picker).toBeDisabled();
    if (id !== "ollama") {
      await expect(model).toHaveValue("");
      await expect(button(page, "Save")).toBeDisabled();
      if (id === "gemini") {
        await button(page, "Load models").click();
        await expect(page.getByRole("alert")).toContainText("MISSING_CREDENTIAL");
      }
      await saveKey(page);
      expect(await page.evaluate(() => window.bridge.settings.mode1.endpoint_url)).not.toEqual(url);
    }
    await button(page, "Load models").click();
    await expect(picker).toBeEnabled();
    if (id === "opencode" || id === "opencode_go") {
      const zen = id === "opencode";
      await expect(picker.locator("option").nth(1)).toContainText((zen ? "zen" : "go") + " · Image input");
      await expect(picker.locator("option").nth(2)).toContainText(zen ? "zen_free · No image input" : "go_free · Image support unknown");
      await model.fill(zen ? "opencode-go/wrong" : "opencode/wrong");
      await expect(button(page, "Save")).toBeDisabled();
    }
    await picker.selectOption(value);
    await expect(model).toHaveValue(value);
    await button(page, "Save").click();
    expect(await page.evaluate(() => window.bridge.settings.mode1)).toMatchObject({
      provider_kind: kind, endpoint_url: url, is_local_server: id === "ollama", model_id: value
    });
    if (id === "opencode_go") await capture(page, info, "go-api");
  }
  await model.fill("direct-input");
  await expect(picker).toHaveValue("");
  await button(page, "Save").click();
  expect(await page.evaluate(() => window.bridge.settings.mode1.model_id)).toBe("direct-input");
  await deleteKey(page);
  await preset.selectOption("opencode");
  await expect(page.locator(".key-title small")).toHaveText("Key saved");
  await preset.selectOption("opencode_go");
  await expect(page.locator(".key-title small")).toHaveText("No saved key");
  expect(await calls(page)).not.toContain("run_doctor_live");
});

test("Mode 1 · free check and consent allow manual only, doctor unlocks Enter, key changes revoke it", async ({page}) => {
  await start(page, "&mode=fullscreen");
  await button(page, "Screen Capture").click();
  await settingsPage(page, "Mode 1 · API");
  await button(page, "Free diagnosis").click();
  await consent(page);
  await expect(page.getByRole("button", { name: /Run once/ })).toBeEnabled();
  await button(page, "Settings").click();
  await expect(page.locator(".default-gates")).toContainText("approved live doctor");
  await assertBlocked(page, "mode1");
  await button(page, "Mode 1 · API").click();
  await button(page, "Review live doctor").click();
  await button(page, "Approve one live call").click();
  await button(page, "Settings").click();
  await page.locator("[name=default_enter_backend]").selectOption("mode1");
  await button(page, "Mode 1 · API").click();
  await saveKey(page);
  await expect(page.locator(".gates")).toContainText("Unchecked");
  await expect(page.locator("#statusPill")).toContainText("OFF");
  await button(page, "Settings").click();
  await assertBlocked(page, "mode1");
});

test("Mode 2 · four Experimental adapters, optional live doctor and explicit manual analysis", async ({ page }, info) => {
  await start(page, "&mode=fullscreen");
  await button(page,"Open Clipboard").click();
  await settingsPage(page,"Mode 2 · CLI");
  const cli = page.locator("[name=active_cli]");
  await expect(cli.locator("option")).toHaveCount(4);
  await expect(cli.locator("option[value=kiro]")).toHaveCount(0);
  for (const id of ["codex","antigravity","opencode","claude_code"]) {
    await cli.selectOption(id);
    await expect(page.locator(".gates")).toContainText("Experimental");
    await expect(page.locator(".settings")).not.toContainText(/Unsupported|manual only/i);
    await expect(button(page,"Review live doctor")).toBeDisabled();
  }
  await button(page,"Load models").click();
  await expect(page.locator(".picker small")).toContainText("Fallback");
  await page.locator("[name=model_id]").fill("demo-2");
  await button(page,"Save").click();
  await doctor(page, true);
  await consent(page);
  await capture(page, info, "cli");
  await button(page,"Settings").click();
  await expect(page.locator("[name=default_enter_backend] option[value=mode2]")).toBeEnabled();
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

for (const [host, name] of Object.entries({
  codex: "Codex", claude_code: "Claude Code", antigravity: "Antigravity", opencode: "OpenCode"
})) {
  test("Mode 2 · " + name + " key, free preflight, consent, default Enter and invalidation", async ({page}, info) => {
    await start(page, "&mode=fullscreen");
    await button(page, "Screen Capture").click();
    await settingsPage(page, "Mode 2 · CLI");
    const cli = page.locator("[name=active_cli]"), picker = page.locator("[name=model]");
    const choose = page.locator("[name=default_enter_backend]");
    const alternate = host === "antigravity" ? "codex" : "antigravity";
    await cli.selectOption(host);
    await expect(cli.locator("option:checked")).toContainText(name);
    await saveKey(page);
    await page.locator("#providerKey").fill("unsaved-placeholder");
    await cli.selectOption(alternate);
    await expect(page.locator("#providerKey")).toHaveValue("");
    await expect(page.locator(".key-title small")).toHaveText("No saved key");
    await cli.selectOption(host);
    await expect(page.locator(".key-title small")).toHaveText("Key saved");
    await button(page, "Load models").click();
    await expect(picker).toBeEnabled();
    if (host === "opencode") {
      const plan = page.locator("[name=plan]");
      await expect(picker.locator("optgroup")).toHaveCount(2);
      await plan.selectOption("zen");
      await expect(picker.locator("optgroup")).toHaveAttribute("label", "OpenCode Zen");
      await expect(picker.locator("optgroup option")).toHaveText(["Zen Vision · zen · Image input", "Zen Text · zen_free · No image input"]);
      await picker.selectOption("opencode/vision");
      await expect(page.locator("[name=model_id]")).toHaveValue("opencode/vision");
      await plan.selectOption("go");
      await expect(picker.locator("optgroup")).toHaveAttribute("label", "OpenCode Go");
      await expect(picker.locator("optgroup option")).toHaveText(["Go Vision · go · Image input", "Go Demo · go_free · Image support unknown"]);
      await expect(page.locator("[name=model_id]")).toHaveValue("opencode/vision");
    }
    const id = host === "opencode" ? "opencode-go/vision" : host + "-demo";
    await picker.selectOption(id);
    await expect(page.locator("[name=model_id]")).toHaveValue(id);
    await button(page, "Save").click();
    expect(await page.evaluate(() => window.bridge.settings.mode2)).toMatchObject({ active_cli: host, model_id: id });
    await expect(button(page, "Review live doctor")).toBeDisabled();
    await button(page, "Free diagnosis").click();
    await expect(page.locator(".gates")).toContainText("Preflight passed");
    if (host === "opencode") await capture(page, info, "go-cli");
    await button(page, "Settings").click();
    await expect(page.locator(".default-gates")).toContainText("Preview and allow");
    await assertBlocked(page, "mode2");
    await button(page, "Mode 2 · CLI").click();
    await consent(page);
    await button(page, "Settings").click();
    await expect(choose.locator("option[value=mode2]")).toBeEnabled();
    await choose.selectOption("mode2");
    await expect(page.locator("#statusPill")).toContainText(id);
    if (host === "opencode") await capture(page, info, "default-enter");
    await button(page, "Editor").click();
    await page.keyboard.press("Enter");
    await expect(page.locator(".analysis")).toContainText("Analyzing");
    expect(await page.evaluate(() => window.bridge.data)).toMatchObject({
      defaultEnter: true, request: { backend: "mode2", host }
    });
    await page.evaluate(() => window.bridge.finish());
    await expect(page.locator("#analysisPreview")).toBeVisible();
    await page.locator(".analysis").getByRole("button", { name: "Editor" }).click();
    await settingsPage(page, "Mode 2 · CLI");
    await deleteKey(page);
    await expect(page.locator(".gates")).toContainText("Unchecked");
    await expect(button(page, "Revoke consent")).toHaveCount(0);
    await button(page, "Settings").click();
    await assertBlocked(page, "mode2");
    const c = await calls(page);
    expect(c).toEqual(expect.arrayContaining(["has_mode2_api_key", "save_mode2_api_key", "clear_mode2_api_key", "list_mode2_models"]));
    expect(c).not.toContain("request_doctor_approval");
    expect(c).not.toContain("run_doctor_live");
  });
}

test("Mode 2 · CLI login, empty catalog, default model and consent withdrawal", async ({page}) => {
  await start(page, "&mode=fullscreen&empty");
  await button(page, "Open Clipboard").click();
  await settingsPage(page, "Mode 2 · CLI");
  await page.locator("[name=active_cli]").selectOption("antigravity");
  await button(page, "Load models").click();
  await expect(page.locator(".picker")).toContainText("No models found");
  await expect(page.locator("[name=model_id]")).toHaveValue("");
  await button(page, "Save").click();
  await button(page, "Free diagnosis").click();
  await consent(page);
  await button(page, "Settings").click();
  await page.locator("[name=default_enter_backend]").selectOption("mode2");
  await expect(page.locator("#statusPill")).toContainText("CLI default");
  await button(page, "Mode 2 · CLI").click();
  await button(page, "Revoke consent").click();
  await button(page, "Settings").click();
  await assertBlocked(page, "mode2");
  expect(await calls(page)).not.toContain("save_mode2_api_key");
});

test("Mode 2 · failed isolation check leaves the installed CLI locked", async ({page}) => {
  await start(page, "&missingFlags&backend=mode2&verified");
  await settingsPage(page, "Mode 2 · CLI");
  await button(page, "Free diagnosis").click();
  await expect(page.locator(".gates")).toContainText("Failed");
  await expect(page.getByRole("status")).toContainText("isolation flags");
  const notes = page.getByRole("list", { name: "Check details" });
  await expect(notes).toContainText("missing isolation flag");
  await expect(notes).toHaveClass(/warning/);
  await expect(page.locator("#statusPill")).toContainText("OFF");
  await expect(button(page, "Review live doctor")).toBeDisabled();
  await button(page, "Settings").click();
  await assertBlocked(page, "mode2");
});

test("Mode 2 · a stale approval flag cannot bypass any individual gate", async ({page}) => {
  for (const override of [{ adapter_support: "unsupported" }, { connection_status: "failed" },
    { consent_valid: false }, { fingerprint_valid: false }, { can_run_manually: false }, { eligible_default_enter: false }]) {
    await start(page, "&mode=fullscreen&backend=mode2&verified");
    await expect(page.locator("#statusPill")).toContainText("demo");
    await page.evaluate(patch => Object.assign(window.bridge.gates.find((g: any) => g.host === "claude_code"), patch), override);
    await button(page, "Screen Capture").click();
    await expect(stage(page)).toBeVisible();
    await expect(page.locator("#statusPill")).toContainText("OFF");
    await page.keyboard.press("Enter");
    await expect.poll(() => calls(page)).toContain("commit_mode0_copy");
    expect(await calls(page)).not.toContain("start_background_analysis");
  }
});

async function coverage(page: Page) {
  const missing = await page.locator("button,select,input:not([hidden]),summary,canvas").evaluateAll(nodes =>
    nodes.filter(n => !n.getAttribute("data-tip")?.trim()).map(n => n.outerHTML.slice(0, 100)));
  expect(missing).toEqual([]);
}

async function tip(page: Page, locator: Locator, contains: string, key?: string, focus = false) {
  if (focus) {
    await page.mouse.move(1, 1);
    await locator.focus();
  } else await locator.hover();
  const tooltip = page.getByRole("tooltip");
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toContainText(contains);
  await expect(locator).toHaveAttribute("aria-describedby", "controlHelp");
  if (key) await expect(tooltip.locator("kbd")).toContainText(key);
  await expect(tooltip).toHaveCSS("pointer-events", "none");
  await expect(tooltip).toBeInViewport({ ratio: 1 });
}

test("help · localized hover, keyboard focus, disabled tools and viewport edges", async ({page}, info) => {
  await start(page, "&mode=fullscreen");
  await coverage(page);
  await tip(page, button(page, "Settings"), "change output");
  const tab = info.project.name === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
  await page.keyboard.press(tab);
  await expect(page.locator("#topbarLangSelect")).toBeFocused();
  await expect(page.getByRole("tooltip")).toContainText("Memos stay as written");
  await page.mouse.move(1, 1);
  await page.keyboard.press(tab);
  await expect(page.getByRole("tooltip")).toContainText("change output");
  await tip(page, button(page, "Screen Capture"), "monitor", "Control+Shift+Alt+D");
  await button(page, "Screen Capture").click();
  await coverage(page);
  const mod = await page.evaluate(() => /Mac|iPhone|iPad/.test(navigator.platform) ? "Cmd" : "Ctrl");
  await tip(page, page.locator("#undoBtn"), "Undo the last edit", mod + "+Z");
  await expect(page.locator("#undoBtn")).not.toHaveAttribute("data-keys", /Mod\+|Ctrl\/Cmd/);
  await tip(page, page.locator("[data-semantic=unspecified]"), "next shape", "0");
  await tip(page, page.locator("#copySecondaryBtn"), "without sending", "Shift+Enter", true);
  await page.setViewportSize({ width: 720, height: 620 });
  for (const [lang, redact, local] of [["zh","拖动矩形","本地复制"], ["ja","ドラッグで囲む","外部送信せず"],
    ["ko","사각형으로 드래그","외부 전송 없이"], ["en","Drag a rectangle","without sending"]]) {
    await page.locator("#topbarLangSelect").selectOption(lang);
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await tip(page, page.locator("#redactBtn"), redact, "R");
    await tip(page, page.locator("#copyPrimaryBtn"), local, "Enter");
    if (lang === "ko") await capture(page, info, "tooltip-bottom-ko");
  }
  await page.mouse.move(0, 0);
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await page.setViewportSize({ width: 1180, height: 780 });
  await draw(page, [35,60], [230,130]);
  await coverage(page);
  await tip(page, page.locator("[data-kind=lasso]"), "without redrawing", "Tab");
  await tip(page, page.locator("[data-link=from]"), "start");
  await tip(page, button(page, "Memo"), "double-click", "M");
  await button(page, "Memo").click();
  await coverage(page);
  await page.locator("#shapeMemo").press("Escape");
  await settingsPage(page, "Shortcuts");
  await coverage(page);
  await page.locator("input[name=toggle_redact_tool]").fill("KeyB");
  await button(page, "Save").click();
  await button(page, "Settings").click();
  await coverage(page);
  await tip(page, page.locator("#skillToggle"), "drawprompt", undefined, true);
  await tip(page, page.locator("[name=default_enter_backend]"), "offline copy", "Enter");
  await button(page, "Mode 1 · API").click();
  await coverage(page);
  await tip(page, page.locator("[name=preset]"), "URL");
  await tip(page, button(page, "Load models"), "without generating");
  await tip(page, button(page, "Review live doctor"), "separate approval");
  await button(page, "Mode 2 · CLI").click();
  await coverage(page);
  await tip(page, page.locator("#providerKey"), "never displayed", undefined, true);
  await button(page, "Editor").click();
  await tip(page, page.locator("#redactBtn"), "Drag a rectangle", "B");
  expect(await calls(page)).not.toContain("run_doctor_live");
});

test("help · Enter on a focused disclosure toggles the preview without sending the capture", async ({page}) => {
  await start(page, "&mode=fullscreen&backend=mode2&verified");
  await button(page, "Screen Capture").click();
  await expect(page.locator("#statusPill")).toContainText("Analyze");
  const summary = page.locator("details:has(#jsonPreview) summary");
  await tip(page, summary, "Expand", undefined, true);
  await summary.press("Enter");
  await expect(page.locator("#jsonPreview")).toBeVisible();
  expect(await calls(page)).not.toContain("start_background_analysis");
  expect(await calls(page)).not.toContain("commit_mode0_copy");
});

test("help · overlay and harness use shared tips and clean up on handoff", async ({page}, info) => {
  await start(page, "&overlay&mode=fullscreen");
  await page.evaluate(() => window.bridge.prepare());
  await expect(stage(page)).toBeVisible();
  await coverage(page);
  await tip(page, page.locator("#captureModeSelect"), "visible window");
  await tip(page, page.locator(".tools button").last(), "clipboard unchanged", "Escape");
  await capture(page, info, "overlay-help");
  await tip(page, page.locator(".tools button").filter({hasText: "Editor"}), "detailed editor", "E");
  await page.keyboard.press("e");
  await expect(stage(page)).toHaveCount(0);
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  expect((await calls(page)).filter(c => /api_key|models|presets|doctor/.test(c))).toEqual([]);
  await page.goto(harness);
  await coverage(page);
  await tip(page, page.locator("#demoBtn"), "fresh sample");
  await page.locator("#captureModeSelect").selectOption("fullscreen");
  await tip(page, page.locator("#downloadPngBtn"), "PNG");
  await tip(page, page.locator("#recropBtn"), "replace the current crop", undefined, true);
  await capture(page, info, "harness-help");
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

test("a failed agent handoff save is reported after a successful copy", async ({ page }) => {
  await start(page, "&handoffError&mode=fullscreen");
  await button(page,"Screen Capture").click();
  await page.keyboard.press("Enter");
  await expect.poll(() => calls(page)).toContain("commit_mode0_copy");
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("HANDOFF_STORAGE_FAILED");
  await expect(alert).toContainText("Agent handoff files could not be saved or removed.");
  await expect(alert).not.toContainText("sensitive detail");
  await expect(page.locator("#profileSelect")).toBeVisible();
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
  for (const [lang, off] of [["zh","关闭"], ["ja","オフ"], ["ko","꺼짐"], ["en","OFF"]]) {
    await page.locator("#topbarLangSelect").selectOption(lang);
    await expect(page.locator("html")).toHaveAttribute("lang",lang);
    await page.evaluate(() => window.bridge.error("HOTKEY_CONFLICT"));
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("HOTKEY_CONFLICT");
    await expect(alert).not.toContainText("sensitive detail");
    await expect(page.locator("#statusPill")).toContainText(off);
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
  await expect(page.getByRole("link", { name: /Open release page/ })).toHaveAttribute(
    "href", "https://github.com/bunnyloop7/draw2prompt/releases/tag/v1.1.0"
  );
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

test("settings · agent access needs consent, offers copy-only registration commands and turns off", async ({ page }) => {
  await start(page);
  await button(page,"Settings").click();
  const toggle = page.getByLabel("Agent access (MCP)");
  const consent = "Registered agents can read your recently copied results without asking again. If an agent uses a cloud model, the images are sent to that provider.";
  await expect(toggle).not.toBeChecked();
  await expect(page.getByText(consent)).toHaveCount(0);
  await toggle.check();
  await expect(page.getByRole("note")).toHaveText(consent);
  await coverage(page);
  await button(page,"Cancel").click();
  await expect(toggle).not.toBeChecked();
  expect(await calls(page)).not.toContain("set_agent_handoff_enabled");
  expect(await page.evaluate(() => window.bridge.settings.agent_handoff_enabled)).toBe(false);
  await toggle.check();
  await button(page,"Agree and turn on").click();
  await expect.poll(() => page.evaluate(() => window.bridge.settings.agent_handoff_enabled)).toBe(true);
  await expect(toggle).toBeChecked();
  await expect(page.getByRole("note")).toHaveText(consent);
  const items = page.locator(".mcp-commands li");
  await expect(items).toHaveCount(5);
  await expect(items.filter({ hasText: "Image receipt verified on macOS" })).toHaveCount(4);
  await expect(items.filter({ hasText: "Image receipt unverified" })).toHaveCount(1);
  await expect(items.nth(1)).toContainText("claude mcp add --scope user draw2prompt -- '/Applications/Demo Tools/draw2prompt.app/Contents/MacOS/draw2prompt' --mcp-stdio");
  await coverage(page);
  await button(page,"Copy command · Kiro").click();
  await expect(page.getByRole("status")).toContainText("Copied");
  expect(await page.evaluate(() => window.bridge.data.copiedCommand)).toBe(
    "kiro-cli mcp add --name draw2prompt --scope global --command '/Applications/Demo Tools/draw2prompt.app/Contents/MacOS/draw2prompt' --args=--mcp-stdio");
  expect(await calls(page)).not.toContain("copy_plain_text");
  for (const [lang, label, note, unverified] of [
    ["zh", "代理访问 (MCP)", "图片会发送给对应的提供商", "图片接收未确认"],
    ["ja", "エージェント連携 (MCP)", "画像はその提供元に送信されます", "画像受信未確認"],
    ["ko", "에이전트 연결 (MCP)", "등록한 에이전트가 복사를 마친 최근 결과를 추가 확인 없이 읽을 수 있고, 그 에이전트가 클라우드 모델을 쓰면 이미지가 해당 제공사로 전송됩니다.", "이미지 수신 미확인"],
    ["en", "Agent access (MCP)", consent, "Image receipt unverified"]
  ]) {
    await page.locator("#topbarLangSelect").selectOption(lang);
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await expect(page.getByLabel(label)).toBeChecked();
    await expect(page.getByRole("note")).toContainText(note);
    await expect(items.filter({ hasText: unverified })).toHaveCount(1);
    await coverage(page);
  }
  await toggle.uncheck();
  await expect.poll(() => page.evaluate(() => window.bridge.settings.agent_handoff_enabled)).toBe(false);
  await expect(items).toHaveCount(0);
  await expect(page.getByRole("note")).toHaveCount(0);
  expect((await calls(page)).filter(c => c === "set_agent_handoff_enabled")).toHaveLength(2);
});

test("editor · one undo step per global memo edit, Esc restores it, memo inputs follow the schema limits", async ({ page }) => {
  await start(page, "&mode=fullscreen");
  await button(page, "Screen Capture").click();
  await expect(stage(page)).toBeVisible();
  const input = page.locator("#globalMemoInput");
  await expect(input).toHaveAttribute("maxlength", "1000");
  await input.click();
  await input.pressSequentially("fox  left ");
  await input.press("Enter");
  await expect(input).not.toBeFocused();
  await expect(input).toHaveValue("fox  left ");
  expect((await geometry(page)).global_memo).toBe("fox  left");
  // Ten keystrokes, one undo step.
  await page.keyboard.press("Control+z");
  await expect(input).toHaveValue("");
  await page.keyboard.press("Control+y");
  await expect(input).toHaveValue("fox  left ");
  // Esc restores the value the edit started from and records nothing.
  await input.click();
  await input.pressSequentially("xyz");
  await input.press("Escape");
  await expect(input).toHaveValue("fox  left ");
  await expect(stage(page)).toBeVisible();
  await page.keyboard.press("Control+z");
  await expect(input).toHaveValue("");
  // Leaving the field also confirms the edit as one step.
  await input.click();
  await input.pressSequentially("ab");
  await input.blur();
  await page.keyboard.press("Control+z");
  await expect(input).toHaveValue("");
  await draw(page, [60,130],[210,100]);
  await page.keyboard.press("m");
  await expect(page.locator("#shapeMemo")).toHaveAttribute("maxlength", "500");
  await page.locator("#shapeMemo").press("Escape");
});

test("Mode 2 · a live doctor answer that does not name the drawn colour fails with its reason", async ({ page }) => {
  await start(page, "&mode=fullscreen&doctorMismatch");
  await settingsPage(page, "Mode 2 · CLI");
  await button(page, "Free diagnosis").click();
  await button(page, "Review live doctor").click();
  await button(page, "Approve one live call").click();
  await expect(page.getByRole("alert")).toContainText("PROVIDER_FAILED");
  await expect(page.locator(".gates")).toContainText("Failed");
  const notes = page.getByRole("list", { name: "Check details" });
  await expect(notes).toContainText("does not name the red square");
  await expect(notes).toContainText("answer: I cannot see any image");
  await expect(notes).toHaveClass(/warning/);
  await button(page, "Settings").click();
  await assertBlocked(page, "mode2");
});

test("Mode 2 · switching CLI drops the model and opencode needs provider/model", async ({ page }) => {
  await start(page, "&mode=fullscreen");
  await settingsPage(page, "Mode 2 · CLI");
  const cli = page.locator("[name=active_cli]"), model = page.locator("[name=model_id]");
  await model.fill("demo-2");
  await button(page, "Save").click();
  await cli.selectOption("opencode");
  await expect(model).toHaveValue("");
  for (const bad of ["big-pickle", "opencode/", "/big-pickle", "opencode/#high", "opencode/x#", "opencode/x#high#low"]) {
    await model.fill(bad);
    await expect(button(page, "Save")).toBeDisabled();
  }
  const variant = "opencode-go/deepseek-v4.1-flash#high";
  await model.fill(variant);
  await button(page, "Save").click();
  expect(await page.evaluate(() => window.bridge.settings.mode2.model_id)).toBe(variant);
  await model.fill("opencode/big-pickle");
  await button(page, "Save").click();
  expect(await page.evaluate(() => window.bridge.settings.mode2)).toMatchObject({ active_cli: "opencode", model_id: "opencode/big-pickle" });
  // The IPC itself drops a model carried over from the previous CLI.
  const saved = await page.evaluate(() => (window as any).__TAURI_INTERNALS__.invoke("update_mode2_config",
    { config: { active_cli: "antigravity", model_id: "opencode/big-pickle", timeout_ms: 30000 } }));
  expect(saved.mode2).toMatchObject({ active_cli: "antigravity", model_id: "" });
  // Kiro stays available in Mode 0 host selector.
  await button(page, "Settings").click();
  await expect(page.locator("#hostSelect option[value=kiro]")).toHaveCount(1);
});

test("Mode 1 · an unreachable OpenCode catalog warns in diagnosis and preview without blocking", async ({ page }) => {
  await start(page, "&mode=fullscreen&catalogDown");
  await button(page, "Screen Capture").click();
  await settingsPage(page, "Mode 1 · API");
  await page.locator("[name=preset]").selectOption("opencode");
  await saveKey(page);
  await button(page, "Load models").click();
  await page.locator("[name=model]").selectOption("opencode/vision");
  await button(page, "Save").click();
  await button(page, "Free diagnosis").click();
  await expect(page.locator(".gates")).toContainText("Preflight passed");
  const notes = page.getByRole("list", { name: "Check details" });
  await expect(notes).toContainText("image support of");
  await expect(notes).toContainText("unconfirmed");
  await expect(notes).not.toHaveClass(/warning/);
  await button(page, "Preview transfer").click();
  await expect(page.locator(".preview .warning")).toContainText("falls back to chat completions");
  await expect(button(page, "Allow transfers to this model")).toBeEnabled();
  expect((await calls(page)).filter(c => c === "preview_external_payload")).toHaveLength(1);
  expect(await page.evaluate(() => window.bridge.data.backend)).toBe("mode1");
});

test("settings · provider pages show no leftover English in Chinese, Japanese and Korean", async ({ page }) => {
  await start(page, "&mode=fullscreen");
  await settingsPage(page, "Mode 2 · CLI");
  const words = {
    zh: { nav1: "Mode 1 · API 连接", nav2: "Mode 2 · CLI 工具", h1: "Mode 1 · 自带密钥 / Ollama", h2: "Mode 2 · 命令行工具",
      tier: "实验性 (Experimental)", off: "未同意", url: "请求 URL", cli: "CLI 工具" },
    ja: { nav1: "Mode 1 · API 接続", nav2: "Mode 2 · CLI ツール", h1: "Mode 1 · 自分のキー / Ollama", h2: "Mode 2 · コマンドラインツール",
      tier: "試験運用 (Experimental)", off: "未同意", url: "リクエスト URL", cli: "CLI ツール" },
    ko: { nav1: "Mode 1 · API 연결", nav2: "Mode 2 · CLI 도구", h1: "Mode 1 · 내 API 키 / Ollama", h2: "Mode 2 · 명령줄 도구",
      tier: "실험적 (Experimental)", off: "동의 안 함", url: "요청 URL", cli: "CLI 도구" }
  };
  for (const [lang, w] of Object.entries(words)) {
    await page.locator("#topbarLangSelect").selectOption(lang);
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await expect(page.locator(".settings h2").first()).toHaveText(w.h2);
    await expect(page.locator(".gates")).toContainText(w.tier);
    await expect(page.locator(".gates")).toContainText(w.off);
    await expect(page.locator(".gates")).not.toContainText(/\b(ON|OFF)\b/);
    await expect(page.locator(".config label").first()).toContainText(w.cli);
    await expect(page.locator("[name=active_cli] option").first()).toContainText(w.tier);
    await coverage(page);
    await button(page, w.nav1).click();
    await expect(page.locator(".settings h2").first()).toHaveText(w.h1);
    await expect(page.locator(".endpoint label").first()).toContainText(w.url);
    await button(page, w.nav2).click();
  }
  await page.locator("#topbarLangSelect").selectOption("en");
  await expect(button(page, "Mode 1 · API")).toBeVisible();
  await expect(page.locator(".gates")).toContainText("OFF");
});

test("help · a long tip in a short window is widened instead of cut off", async ({ page }) => {
  await start(page);
  await page.setViewportSize({ width: 900, height: 60 });
  const tooltip = page.getByRole("tooltip");
  await tip(page, page.locator("#topbarLangSelect"), "Memos stay as written");
  expect(await tooltip.evaluate(e => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(0);
  await page.mouse.move(1, 59);
  await page.setViewportSize({ width: 900, height: 600 });
  await tip(page, page.locator("#topbarLangSelect"), "Memos stay as written");
  await expect(tooltip).toHaveCSS("font-size", "13px");
  await expect(tooltip).toHaveCSS("max-width", "330px");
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

test("memo privacy · PNG and preview mask the same key without losing editable text", async ({page}) => {
  await page.goto(harness);
  await page.locator("#captureModeSelect").selectOption("fullscreen");
  await draw(page, [80, 120], [940, 430]);
  const input = page.locator("#shapeMemo");
  async function exportMemo(value: string) {
    await page.keyboard.press("m");
    await input.fill(value);
    await input.press("Enter");
    const download = page.waitForEvent("download");
    await page.locator("#downloadPngBtn").click();
    return readFile((await (await download).path())!);
  }
  const first = await exportMemo("sk-proj-" + "a".repeat(30));
  const secondKey = "sk-proj-" + "b".repeat(30);
  expect((await exportMemo(secondKey)).equals(first)).toBe(true);
  await expect(page.locator("#promptPreview")).toContainText("***REDACTED***");
  expect((await geometry(page)).shapes[0].memo).not.toContain(secondKey);
  await page.keyboard.press("m");
  await expect(input).toHaveValue(secondKey);
  await input.press("Escape");
  expect((await exportMemo("Move left")).equals(first)).toBe(false);
  await page.locator("#globalMemoInput").fill("-----BEGIN " + "PRIVATE KEY-----" + "hidden");
  const doc = await geometry(page);
  expect(doc.global_memo).toBe("***PRIVATE_KEY_REDACTED***");
  expect(doc.shapes[0].memo).toBe("Move left");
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
    expectMaskedRgba(await pixel(page, 120,90));
    // Compare the physical pixels. Element screenshots may include a fractional
    // CSS border pixel when platform fonts change the surrounding toolbar height.
    const png = await stage(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL().split(",")[1]);
    expect(Buffer.from(png, "base64")).toMatchSnapshot(app + "-mask.png", { maxDiffPixels: 0, threshold: 0 });
  }
});

test("export · vision presets list the real output size and keep redactions opaque in the PNG", async ({page}) => {
  await page.goto(harness);
  const base64 = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 3840; c.height = 2160;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#329678"; ctx.fillRect(0,0,3840,2160);
    ctx.fillStyle = "#e7d6a8"; ctx.fillRect(1920,0,1920,2160);
    return c.toDataURL().split(",")[1];
  });
  await page.locator("#fileInput").setInputFiles({ name: "uhd.png", mimeType: "image/png", buffer: Buffer.from(base64,"base64") });
  await expect(stage(page)).toHaveAttribute("width","3840");
  await page.keyboard.press("Enter");
  await expect(page.locator("#cropHint")).toHaveCount(0);
  const select = page.locator("#exportResSelect");
  for (const [lang, name] of [["zh","视觉标准（1568 px / 1568 令牌）"], ["ja","ビジョン標準（1568 px / 1568 トークン）"],
    ["ko","비전 표준 (1568 px / 1568 토큰)"], ["en","Vision standard (1568 px / 1568 tokens)"]]) {
    await page.locator("#topbarLangSelect").selectOption(lang);
    await expect(select.locator("option[value=vision_standard]")).toHaveText(name + " · 1456 × 819 px");
  }
  await expect(select.locator("option[value=vision_high]")).toContainText("2576 × 1449 px");
  await expect(select.locator("option[value=original]")).toContainText("3840 × 2160 px");
  await expect(select.locator("option[value=max_2048]")).toContainText("2048 × 1152 px");
  await page.keyboard.press("r");
  await draw(page, [1500,700], [2400,1400]);
  expect((await geometry(page)).redactions).toHaveLength(1);
  for (const [preset, w, h] of [["vision_standard",1456,819], ["vision_high",2576,1449]] as const) {
    await select.selectOption(preset);
    expect((await geometry(page)).frame.export_px).toEqual([w, h]);
    const download = page.waitForEvent("download");
    await page.locator("#downloadPngBtn").click();
    const bytes = await readFile((await (await download).path())!);
    const sample = (x: number, y: number) => page.evaluate(async ({ b64, x, y }) => {
      const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), ch => ch.charCodeAt(0))], { type: "image/png" }));
      const canvas = document.createElement("canvas");
      canvas.width = bmp.width; canvas.height = bmp.height;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(bmp, 0, 0);
      const result = [bmp.width, bmp.height, ...ctx.getImageData(x, y, 1, 1).data];
      bmp.close();
      return result;
    }, { b64: bytes.toString("base64"), x: Math.round(x * w / 3840), y: Math.round(y * h / 2160) });
    for (const [x, y] of [[1520,720], [1700,850], [2380,1380], [1950,1050]]) {
      const [pw, ph, ...rgba] = await sample(x, y);
      expect([pw, ph]).toEqual([w, h]);
      expectMaskedRgba(rgba);
    }
    const [, , ...outside] = await sample(3200, 1800);
    expect(outside[0]).toBeGreaterThan(200);
  }
});

test("editor · live selection readout and arrow-key nudging of shapes and redactions", async ({ page }) => {
  await start(page);
  await button(page, "Screen Capture").click();
  await expect(page.locator("#cropHint")).toBeVisible();

  // Live selection readout appears during region drag and clears once the crop is confirmed
  const box = (await stage(page).boundingBox())!;
  const [cw, ch] = await stage(page).evaluate((c: HTMLCanvasElement) => [c.width, c.height]);
  const toScreen = (x: number, y: number): [number, number] => [box.x + x * box.width / cw, box.y + y * box.height / ch];
  await page.mouse.move(...toScreen(120, 80));
  await page.mouse.down();
  await page.mouse.move(...toScreen(420, 260));
  // Live readout pill sits above top-left of selection (x=120..215, y=52..74): both dark pill and bright label text render
  await expect.poll(() => stage(page).evaluate((c: HTMLCanvasElement) => {
    const data = c.getContext("2d")!.getImageData(122, 54, 88, 18).data;
    let dark = 0, bright = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i]! < 35 && data[i + 1]! < 45 && data[i + 2]! < 65) dark++;
      if (data[i]! > 180 && data[i + 1]! > 180 && data[i + 2]! > 180) bright++;
    }
    return dark > 200 && bright > 20;
  })).toBe(true);
  await page.mouse.up();
  await expect(page.locator("#cropHint")).toHaveCount(0);
  expect((await geometry(page)).frame.crop_px).toEqual([120, 80, 300, 180]);

  // Draw an arrow, verify Shift+Arrow and Arrow nudge update geometry and preserve immutable #1 + undo
  await draw(page, [40, 40], [140, 40]);
  const before = (await geometry(page)).shapes[0];
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("ArrowDown");
  const after = (await geometry(page)).shapes[0];
  expect(after.n).toBe(1);
  expect(after.arrow.start[0]).toBeGreaterThan(before.arrow.start[0]);
  expect(after.arrow.start[1]).toBeGreaterThan(before.arrow.start[1]);
  // Arrow keys inside the global memo input must not nudge the selected shape
  await page.locator("#globalMemoInput").click();
  await page.keyboard.press("Shift+ArrowRight");
  expect((await geometry(page)).shapes[0].arrow.start).toEqual(after.arrow.start);
  await page.locator("#globalMemoInput").press("Escape");
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  expect((await geometry(page)).shapes[0].arrow.start).toEqual(before.arrow.start);

  // Selected redaction box also nudges cleanly and updates baked canvas pixels
  await page.keyboard.press("r");
  await draw(page, [20, 20], [80, 60]);
  const rBefore = (await geometry(page)).redactions[0].bbox;
  await page.keyboard.press("Shift+ArrowRight");
  const rAfter = (await geometry(page)).redactions[0].bbox;
  expect(rAfter[0]).toBeGreaterThan(rBefore[0]);
  expect(rAfter[2]).toBeCloseTo(rBefore[2], 1);
  // Newly covered right strip (x=85, y=50, below arrow at y=40) is masked; vacated left strip (x=24, y=50) is unmasked
  expectMaskedRgba(await pixel(page, 85, 50));
  expect(await pixel(page, 24, 50)).toEqual([50, 150, 120, 255]);
});

test("v1.1 + v1.2 · direct manipulation, recrop undo, inline popover, pin, keep_fixed, export preset and Ctrl+V", async ({ page }) => {
  await start(page, "&mode=fullscreen");
  await button(page, "Screen Capture").click();
  await expect(stage(page)).toBeVisible();
  await coverage(page);

  // Pin tool (P) + keep_fixed role (5)
  await page.keyboard.press("p");
  await click(page, 100, 100);
  expect((await geometry(page)).schema_version).toBe(2);
  expect((await geometry(page)).shapes[0]).toMatchObject({ n: 1, kind: "point" });

  // Inline memo popover opens without blocking scrim and stays IME-safe
  await page.keyboard.press("m");
  await expect(page.locator(".memo-popover")).toBeVisible();
  await expect(page.locator(".scrim")).toHaveCount(0);
  await memo(page);
  expect((await geometry(page)).shapes[0].memo).toBe("한글 메모");

  // Keep-fixed rectangle (5) + direct drag move + resize handle
  await page.keyboard.press("5");
  await draw(page, [220, 80], [380, 80], [380, 200], [220, 200], [220, 82]);
  expect((await geometry(page)).shapes[1]).toMatchObject({ n: 2, kind: "rect", semantic: "keep_fixed" });
  const rectBefore = (await geometry(page)).shapes[1].bbox;
  await draw(page, [300, 140], [340, 160]);
  const rectMoved = (await geometry(page)).shapes[1].bbox;
  expect(rectMoved[0]).toBeGreaterThan(rectBefore[0]);
  expect(rectMoved[1]).toBeGreaterThan(rectBefore[1]);
  // Resize bottom-right handle
  const brX = Math.round(((rectMoved[0] + rectMoved[2]) / 100) * 640);
  const brY = Math.round(((rectMoved[1] + rectMoved[3]) / 100) * 360);
  await draw(page, [brX, brY], [brX + 40, brY + 30]);
  const rectResized = (await geometry(page)).shapes[1].bbox;
  expect(rectResized[2]).toBeGreaterThan(rectMoved[2]);

  // Curved arrow + endpoint handle drag
  await page.keyboard.press("2");
  await draw(page, [100, 100], [200, 20], [300, 100]);
  expect((await geometry(page)).shapes[2]).toMatchObject({ n: 3, kind: "arrow", from_ids: ["s1"] });
  await expect(page.locator("#promptPreview")).toContainText("drawprompt-format: 2");
  await expect(page.locator("#promptPreview")).toContainText("curved via");
  await expect(page.locator("#promptPreview")).toContainText("keep fixed");
  const endBefore = (await geometry(page)).shapes[2].arrow.end;
  await draw(page, [300, 100], [420, 140]);
  expect((await geometry(page)).shapes[2].arrow.end[0]).toBeGreaterThan(endBefore[0]);

  // Re-crop drops out-of-bounds pin #1 and clipped arrow #3, preserves immutable #2, and single Undo restores all
  await page.locator("#recropAdjustBtn").click();
  await draw(page, [200, 40], [600, 320]);
  expect((await geometry(page)).shapes.map((s: any) => s.n)).toEqual([2]);
  await page.keyboard.press("Control+z");
  expect((await geometry(page)).shapes.map((s: any) => s.n)).toEqual([1, 2, 3]);
  expect((await geometry(page)).frame.crop_px).toEqual([0, 0, 640, 360]);

  // Color picker (C) copies sRGB HEX via Rust IPC
  await stage(page).hover({ position: { x: 40, y: 40 } });
  await page.keyboard.press("c");
  await expect.poll(() => calls(page)).toContain("copy_plain_text");
  expect(await page.evaluate(() => window.bridge.data.copiedText)).toMatch(/^#[0-9A-F]{6}$/);

  // Loupe & Zoom toggles work cleanly
  await page.locator("#loupeBtn").click();
  await expect(page.locator("#loupeBtn")).toHaveAttribute("aria-pressed", "true");
  await page.locator("#zoomInBtn").click();
  await expect(page.locator("#zoomFitBtn")).toContainText("125%");
  await page.locator("#zoomFitBtn").click();
  await expect(page.locator("#zoomFitBtn")).toContainText("100%");
  await page.locator("#loupeBtn").click();

  // Ctrl+V inside globalMemoInput does NOT trigger clipboard image capture; outside input DOES
  const clipBefore = (await calls(page)).filter(c => c === "open_clipboard_image_session").length;
  await page.locator("#globalMemoInput").click();
  await page.keyboard.press("Control+v");
  expect((await calls(page)).filter(c => c === "open_clipboard_image_session")).toHaveLength(clipBefore);
  await page.locator("#globalMemoInput").press("Escape");
  await stage(page).focus();
  await page.keyboard.press("Control+v");
  await expect.poll(async () => (await calls(page)).filter(c => c === "open_clipboard_image_session").length).toBe(clipBefore + 1);
});

test("editor · pre-send checks count, select every flagged shape and never block copying", async ({ page }, info) => {
  await page.goto(harness);
  await page.locator("#captureModeSelect").selectOption("fullscreen");
  const flags = page.locator("#ambiguityBtn");
  await expect(flags).toHaveCount(0);
  await page.keyboard.press("1");
  await draw(page, [40,140],[200,140],[200,300],[40,300],[40,142]);
  await expect(flags).toHaveText("1");
  await expect(flags).toHaveAttribute("aria-label", "Needs confirmation 1");
  await page.keyboard.press("r");
  await draw(page, [260,360],[20,100]);
  await expect(flags).toHaveText("2");
  await coverage(page);
  await tip(page, flags, "1/2 · Regions or pins without an action");
  await flags.click();
  await expect(page.locator("#chipBar b")).toHaveText("#1");
  await expect(page.getByRole("status")).toContainText("Regions or pins without an action, memo or linked arrow (#1)");
  await page.mouse.move(1, 1);
  await tip(page, flags, "2/2 · A redaction covers most of these shapes (#1)");
  await page.locator("#globalMemoInput").fill("Blur the card");
  await page.locator("#globalMemoInput").press("Enter");
  await expect(flags).toHaveText("1");
  await expect(page.locator("#promptPreview")).toContainText("A redaction covers most of these shapes (#1)");

  await start(page, "&mode=fullscreen");
  await button(page, "Screen Capture").click();
  await expect(stage(page)).toBeVisible();
  await expect(flags).toHaveCount(0);
  await page.keyboard.press("1");
  await draw(page, [40,40],[160,40],[160,140],[40,140],[40,42]);
  await page.keyboard.press("2");
  await draw(page, [400,60],[560,60]);
  await expect(flags).toHaveText("2");
  for (const [lang, label, region, motion] of [
    ["zh", "需要确认", "未连接箭头的区域或标点（#1）", "既无起点目标也无备注的主体移动箭头（#2）"],
    ["ja", "要確認", "矢印の接続がない領域またはピン（#1）", "始点の対象もメモもない被写体移動の矢印（#2）"],
    ["ko", "확인 필요", "연결된 화살표가 없는 영역이나 핀(#1)", "출발 대상과 메모가 모두 없는 피사체 이동 화살표(#2)"],
    ["en", "Needs confirmation", "Regions or pins without an action, memo or linked arrow (#1)", "Subject-motion arrows without a start target or memo (#2)"]]) {
    await page.locator("#topbarLangSelect").selectOption(lang);
    await expect(flags).toHaveAttribute("aria-label", label + " 2");
    await expect(page.locator("#promptPreview")).toContainText(region);
    await expect(page.locator("#promptPreview")).toContainText(motion);
    await expect(flags).toHaveAttribute("data-tip", /^1\/2 · /);
    await page.mouse.move(1, 1);
    await tip(page, flags, region);
  }
  await flags.click();
  await expect(page.locator("#chipBar b")).toHaveText("#1");
  await flags.click();
  await expect(page.locator("#chipBar b")).toHaveText("#2");
  await expect(page.getByRole("status")).toContainText("Subject-motion arrows without a start target or memo (#2)");
  const tab = info.project.name === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
  await page.locator("#globalMemoInput").focus();
  await page.keyboard.press(tab);
  await expect(flags).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#chipBar b")).toHaveText("#1");
  await page.keyboard.press("Space");
  await expect(page.locator("#chipBar b")).toHaveText("#2");
  expect(await calls(page)).not.toContain("commit_mode0_copy");
  await page.locator("#copyPrimaryBtn").click();
  await expect.poll(() => calls(page)).toContain("commit_mode0_copy");
  const copied = await page.evaluate(() => window.bridge.data.mode0_text as string);
  expect(copied).toContain("[Needs Confirmation]\n- Regions or pins without an action, memo or linked arrow (#1)");
  expect(copied).toContain("- Subject-motion arrows without a start target or memo (#2)");
});

test("output · experimental pixel coordinates appear only while selected and reach the copied text", async ({ page }) => {
  const pinPx = (text: string, w: number, h: number) => {
    const [, x, y, px, py] = /point: center \(([\d.]+)%, ([\d.]+)%\) = \((\d+), (\d+)\)px/.exec(text)!.map(Number);
    expect([px, py]).toEqual([Math.round(x! / 100 * w), Math.round(y! / 100 * h)]);
    return [px!, py!];
  };
  await page.goto(harness);
  await page.locator("#captureModeSelect").selectOption("fullscreen");
  const preview = page.locator("#promptPreview");
  const select = page.locator("#coordStyleSelect");
  await expect(select).toHaveValue("percent");
  await page.keyboard.press("p");
  await click(page, 640, 288);
  await page.keyboard.press("p");
  await page.keyboard.press("1");
  await draw(page, [100,100],[300,100],[300,250],[100,250],[100,102]);
  const before = await preview.textContent();
  expect(before).toMatch(/^drawprompt-format: 2\n/);
  expect(before).not.toContain("px =");
  for (const [lang, label, tipText] of [
    ["zh", "坐标（实验性）", "实验功能"], ["ja", "座標（試験運用）", "試験運用"],
    ["ko", "좌표 표기 (실험 기능)", "실험 기능"], ["en", "Coordinates (experimental)", "Experimental"]]) {
    await page.locator("#topbarLangSelect").selectOption(lang);
    await expect(page.locator("label", { has: select })).toContainText(label);
    await page.mouse.move(1, 1);
    await tip(page, select, tipText);
  }
  await coverage(page);
  await select.selectOption("percent_and_px");
  await expect(preview).toContainText(/^drawprompt-format: 3\n/);
  await expect(preview).toContainText("px = pixels of the exported 1280 × 720 image (x 0–1279, y 0–719)");
  await expect(preview).toContainText(/point: center [^\n]+\)px/);
  const [hx, hy] = pinPx((await preview.textContent())!, 1280, 720);
  expect(Math.abs(hx - 640) + Math.abs(hy - 288)).toBeLessThanOrEqual(2);
  await expect(preview).toContainText(/region: [^\n]+\) = \(\d+, \d+, \d+x\d+\)px/);
  await select.selectOption("percent");
  await expect(preview).toHaveText(before!);

  await start(page, "&mode=fullscreen");
  await button(page, "Screen Capture").click();
  await expect(stage(page)).toBeVisible();
  await page.keyboard.press("p");
  await click(page, 320, 144);
  await page.locator("details:has(#coordStyleSelect) summary").click();
  await page.locator("#coordStyleSelect").selectOption("percent_and_px");
  await expect.poll(() => calls(page)).toContain("save_settings");
  await expect(page.locator("#promptPreview")).toContainText(/point: center [^\n]+\)px/);
  const shown = pinPx((await page.locator("#promptPreview").textContent())!, 640, 360);
  await page.locator("#copyPrimaryBtn").click();
  await expect.poll(() => calls(page)).toContain("commit_mode0_copy");
  const copied = await page.evaluate(() => window.bridge.data.mode0_text as string);
  expect(copied).toMatch(/^drawprompt-format: 3\n/);
  expect(pinPx(copied, 640, 360)).toEqual(shown);
});

test("bundle · B adds without closing, reorder, remove, clear and one ordered copy while Enter stays single", async ({ page }) => {
  const added = async () => (await calls(page)).filter(c => c === "add_to_bundle").length;
  const rows = page.locator("#bundleList [data-item]");
  await start(page, "&mode=fullscreen");
  await button(page, "Screen Capture").click();
  await page.keyboard.press("r");
  await draw(page, [20,20],[120,120]);
  await page.keyboard.press("1");
  await draw(page, [300,100],[450,100],[450,250],[300,250],[300,102]);
  await page.locator("#shapeList button", { hasText: "Redact" }).click();
  await page.keyboard.press("2");
  await draw(page, [350,150],[600,300]);
  await expect(page.locator("#copyBundleBtn")).toHaveCount(0);
  await expect(page.locator("#addBundleBtn")).toHaveAttribute("data-keys", "B");
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "ㅠ", code: "KeyB", isComposing: true, bubbles: true })));
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Process", code: "KeyB", keyCode: 229, bubbles: true })));
  expect(await added()).toBe(0);
  await page.keyboard.press("b");
  await expect(page.getByRole("status")).toContainText("Added to bundle (1/8)");
  expect(await page.evaluate(() => window.bridge.data.bundleAdd.capture_id)).toBe("cap_1234567890");
  expectMaskedRgba((await pngPixel(page, "local", 60, 60)).slice(2));
  await expect(stage(page)).toBeVisible();
  await expect(page.locator("#shapeList button")).toHaveCount(3);
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "ㅠ", code: "KeyB", bubbles: true })));
  await expect.poll(added).toBe(2);
  await expect(rows).toHaveCount(1);
  await expect(page.locator("#copyBundleBtn")).toContainText("Copy bundle · 1");
  await expect(page.locator("#copyBundleBtn")).toHaveAccessibleName(/Copy bundle · 1/);
  await expect(page.locator("#addBundleBtn")).toHaveAccessibleName(/Add to bundle/);
  expect(await calls(page)).not.toContain("commit_mode0_copy");

  await page.keyboard.press("Escape");
  await page.evaluate(() => window.bridge.recapture("cap_second"));
  await button(page, "Screen Capture").click();
  await page.keyboard.press("1");
  await draw(page, [100,200],[250,200],[250,330],[100,330],[100,202]);
  await page.locator("#addBundleBtn").click();
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toContainText("2. 640 × 360 px · Shapes 1");
  await rows.nth(1).getByRole("button", { name: "Move up" }).click();
  await expect(rows.nth(0)).toContainText("Shapes 1");
  await expect(rows.nth(1)).toContainText("Shapes 2");
  await page.keyboard.press("Escape");
  await page.evaluate(() => window.bridge.recapture("cap_third"));
  await button(page, "Screen Capture").click();
  await page.keyboard.press("b");
  await expect(rows).toHaveCount(3);
  await rows.nth(2).getByRole("button", { name: "Remove" }).click();
  await expect(rows).toHaveCount(2);

  await page.locator("#copyBundleBtn").click();
  await expect.poll(() => calls(page)).toContain("commit_bundle_copy");
  const copied = await page.evaluate(() => window.bridge.data.bundleCopy);
  expect(copied.captureIds).toEqual(["cap_second", "cap_1234567890"]);
  const text: string = copied.bundleText;
  expect(text.split("\n").slice(0, 2)).toEqual(["drawprompt-bundle: 1", "[Language] en"]);
  expect(text).toContain("=== image 1/2 === __TEMP_PNG_PATH_1__\ndrawprompt-format: 1");
  expect(text).toContain("=== image 2/2 === __TEMP_PNG_PATH_2__\ndrawprompt-format: 1");
  expect(text).toMatch(/\n- 1-1\) \[target \/ rectangle\]/);
  expect(text).toMatch(/\n- 2-2\) \[subject motion \/ arrow\] from #2-1 /);
  expect(text).toContain("[Redactions] 1 sensitive region(s)");
  expect(text.match(/\[Execution Policy\]/g)).toHaveLength(1);
  await expect(page.getByRole("status")).toContainText("Bundle copied");
  await expect(rows).toHaveCount(0);
  await expect(page.locator("#copyBundleBtn")).toHaveCount(0);
  await expect(stage(page)).toBeVisible();

  await page.keyboard.press("b");
  await expect(rows).toHaveCount(1);
  await page.locator("#clearBundleBtn").click();
  await expect(rows).toHaveCount(0);
  expect(await calls(page)).toEqual(expect.arrayContaining(["move_bundle_item", "remove_bundle_item", "clear_bundle"]));
  await page.keyboard.press("Enter");
  await expect.poll(() => calls(page)).toContain("commit_mode0_copy");
  expect(await page.evaluate(() => window.bridge.data.mode0_text)).toMatch(/^drawprompt-format: 1\n/);
});

test("bundle · limit keeps the edit, GUI profile and Mode 1 disable it with a reason, overlay copies and closes", async ({ page }) => {
  await start(page, "&mode=fullscreen");
  await page.evaluate(() => window.bridge.fillBundle(8));
  await button(page, "Screen Capture").click();
  await page.keyboard.press("1");
  await draw(page, [100,100],[250,100],[250,230],[100,230],[100,102]);
  await page.locator("#globalMemoInput").fill("keep me");
  await page.locator("#globalMemoInput").blur();
  await page.keyboard.press("b");
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("BUNDLE_LIMIT_EXCEEDED");
  await expect(alert).toContainText("Your current edit is kept.");
  await expect(page.locator("#shapeList button")).toHaveCount(1);
  await expect(page.locator("#globalMemoInput")).toHaveValue("keep me");
  await expect(page.locator("#bundleList [data-item]")).toHaveCount(8);
  await page.locator("#topbarLangSelect").selectOption("ko");
  await page.locator("#topbarLangSelect").blur();
  await page.keyboard.press("b");
  await expect(alert).toContainText("지금 편집 내용은 그대로 남아 있습니다.");
  await expect(page.locator("#shapeList button")).toHaveCount(1);
  await page.locator("#topbarLangSelect").selectOption("en");

  await page.locator("#profileSelect").selectOption("gui_web_vlm");
  const add = page.locator("#addBundleBtn");
  await expect(add).toBeDisabled();
  await expect(add).toHaveAttribute("data-tip", /Local Coding Agent profile/);
  await expect(page.locator("#copyBundleBtn")).toBeDisabled();
  const before = (await calls(page)).filter(c => c === "add_to_bundle").length;
  await page.locator("#profileSelect").blur();
  await page.keyboard.press("b");
  await expect(page.getByRole("status")).toContainText("Local Coding Agent profile");
  expect((await calls(page)).filter(c => c === "add_to_bundle")).toHaveLength(before);

  const mode1 = await page.context().newPage();
  await start(mode1, "&backend=mode1&verified&mode=fullscreen");
  await button(mode1, "Screen Capture").click();
  await expect(mode1.locator("#addBundleBtn")).toBeDisabled();
  await expect(mode1.locator("#addBundleBtn")).toHaveAttribute("data-tip", /Mode 0 only/);

  const overlay = await page.context().newPage();
  await start(overlay, "&overlay&mode=fullscreen");
  await overlay.evaluate(() => window.bridge.prepare());
  await expect(stage(overlay)).toBeVisible();
  await draw(overlay, [100,100],[300,200]);
  await overlay.keyboard.press("b");
  await expect.poll(() => calls(overlay)).toContain("add_to_bundle");
  await expect(stage(overlay)).toBeVisible();
  await expect(overlay.locator("#bundleList")).toHaveCount(0);
  await expect(overlay.locator("#copyBundleBtn")).toContainText("· 1");
  await overlay.locator("#copyBundleBtn").click();
  await expect.poll(() => calls(overlay)).toContain("commit_bundle_copy");
  await expect.poll(() => calls(overlay)).toContain("cancel_current_session");
  await expect(stage(overlay)).toHaveCount(0);
  expect(await calls(overlay)).not.toContain("commit_mode0_copy");
});

test("copied session · edit again keeps shapes, memo and undo, and the next copy is a new capture", async ({ page }) => {
  await start(page, "&mode=fullscreen");
  await button(page, "Screen Capture").click();
  await page.keyboard.press("1");
  await draw(page, [100,100],[250,100],[250,230],[100,230],[100,102]);
  await page.keyboard.press("m");
  await memo(page);
  await page.keyboard.press("Enter");
  await expect.poll(() => calls(page)).toContain("commit_mode0_copy");
  expect(await page.evaluate(() => window.bridge.data.capture_id)).toBe("cap_1234567890");
  const reopen = page.getByRole("button", { name: /Edit again · 640 × 360/ });
  await expect(reopen).toBeVisible();
  await reopen.click();
  await expect(page.locator("#shapeList button")).toHaveCount(1);
  const doc = await geometry(page);
  expect(doc.shapes[0].memo).toBe("한글 메모");
  expect(doc.capture_id).toBe("cap_1234567890_edit");
  await page.keyboard.press("Control+z");
  expect((await geometry(page)).shapes[0].memo).toBeFalsy();
  await page.keyboard.press("Control+y");
  await page.keyboard.press("2");
  await draw(page, [350,150],[600,300]);
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => window.bridge.data.capture_id)).toBe("cap_1234567890_edit");
  expect(await page.evaluate(() => JSON.parse(window.bridge.data.geometry_json).shapes.length)).toBe(2);
  await expect(page.getByRole("button", { name: /Edit again/ })).toBeVisible();

  await page.getByRole("button", { name: /Edit again/ }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: /Reopen session/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Edit again/ })).toHaveCount(0);
});

test("copied session · a very long history is dropped instead of blocking the copy", async ({ page }) => {
  await start(page, "&mode=fullscreen");
  await button(page, "Screen Capture").click();
  await page.keyboard.press("1");
  for (let i = 0; i < 10; i++) {
    const [cx, cy] = [60 + (i % 5) * 120, 90 + Math.floor(i / 5) * 160];
    const points: Point[] = Array.from({ length: 40 }, (_, k) => [cx + 40 * Math.cos(k / 6.4), cy + 40 * Math.sin(k / 6.4)]);
    await draw(page, ...points, points[0]);
  }
  for (let i = 0; i < 80; i++) await page.keyboard.press(i % 2 ? "ArrowLeft" : "ArrowRight");
  await page.keyboard.press("Enter");
  await expect.poll(() => calls(page)).toContain("commit_mode0_copy");
  const kept = await page.evaluate(() => window.bridge.data.editor_state_json as string);
  expect(kept.length).toBeLessThanOrEqual(1_000_000);
  const state = JSON.parse(kept);
  expect(state.session.shapes).toHaveLength(10);
  expect(state.session.undoStack).toHaveLength(0);
});

test("editor · the redact tool draws over a selected shape and its handles instead of moving it", async ({ page }) => {
  await start(page, "&mode=fullscreen");
  await button(page, "Screen Capture").click();
  await page.keyboard.press("1");
  await draw(page, [200,100],[400,100],[400,260],[200,260],[200,102]);
  await expect(page.locator("#chipBar")).toBeVisible();
  const before = (await geometry(page)).shapes[0].bbox;
  await page.keyboard.press("r");
  await draw(page, [203,103],[260,150]);
  let doc = await geometry(page);
  expect(doc.redactions).toHaveLength(1);
  expect(doc.shapes[0].bbox).toEqual(before);
  await page.locator("#shapeList button", { hasText: "Rectangle" }).click();
  await draw(page, [300,180],[360,240]);
  doc = await geometry(page);
  expect(doc.redactions).toHaveLength(2);
  expect(doc.shapes[0].bbox).toEqual(before);
  await page.keyboard.press("1");
  await page.locator("#shapeList button", { hasText: "Rectangle" }).click();
  await draw(page, [210,180],[230,200]);
  doc = await geometry(page);
  expect(doc.redactions).toHaveLength(2);
  expect(doc.shapes[0].bbox).not.toEqual(before);
});

test("capture · the last area can be reused on the same screen size only", async ({ page }) => {
  await start(page);
  await button(page, "Screen Capture").click();
  await expect(page.locator("#lastRegionBtn")).toHaveCount(0);
  await draw(page, [120,60],[420,260]);
  expect((await geometry(page)).frame.crop_px).toEqual([120,60,300,200]);
  await page.keyboard.press("Escape");
  await page.evaluate(() => window.bridge.recapture("cap_second"));
  await button(page, "Screen Capture").click();
  await expect(page.locator("#lastRegionBtn")).toContainText("Last area Shift+Enter");
  await expect(page.locator("#lastRegionBtn")).toHaveAttribute("data-tip", /^300 × 200 px/);
  expect((await pixel(page, 300, 160)).slice(0, 3)).toEqual([231, 214, 168]);
  expect((await pixel(page, 600, 330)).slice(0, 3)).not.toEqual([231, 214, 168]);
  await page.keyboard.press("Shift+Enter");
  expect((await geometry(page)).frame.crop_px).toEqual([120,60,300,200]);
  await page.keyboard.press("Escape");
  await page.evaluate(() => window.bridge.recapture("cap_third"));
  await button(page, "Screen Capture").click();
  await page.locator("#lastRegionBtn").click();
  expect((await geometry(page)).frame.crop_px).toEqual([120,60,300,200]);
  await expect(page.locator("#captureModeSelect")).toHaveValue("region");
  await page.keyboard.press("Escape");
  await page.evaluate(() => window.bridge.recapture("cap_fourth"));
  await button(page, "Screen Capture").click();
  await page.keyboard.press("Enter");
  expect((await geometry(page)).frame.crop_px).toEqual([0,0,640,360]);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+v");
  await expect(stage(page)).toBeVisible();
  await expect(page.locator("#lastRegionBtn")).toHaveCount(0);
});

test("bundle · each row shows a thumbnail and the first memo with secrets masked", async ({ page }) => {
  await start(page, "&mode=fullscreen");
  await button(page, "Screen Capture").click();
  await page.keyboard.press("1");
  await draw(page, [100,100],[250,100],[250,230],[100,230],[100,102]);
  await page.keyboard.press("m");
  await page.locator("#shapeMemo").fill("Move here ghp_" + "K".repeat(30));
  await page.locator("#shapeMemo").press("Enter");
  await page.keyboard.press("b");
  const row = page.locator("#bundleList [data-item]");
  await expect(row).toHaveCount(1);
  await expect(row.locator("img")).toBeVisible();
  await expect(row.locator("small")).toContainText("Move here");
  await expect(row.locator("small")).not.toContainText("KKKK");
  await expect(row.getByRole("button", { name: "Remove" })).toBeVisible();
});

test("editor · the memo field and every footer button fit at the default window size in all languages", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 780 });
  await start(page, "&mode=fullscreen");
  await button(page, "Screen Capture").click();
  await page.keyboard.press("0");
  await draw(page, [100,100],[300,200]);
  await page.keyboard.press("b");
  await expect(page.locator("#copyBundleBtn")).toBeVisible();
  await expect(page.locator("#ambiguityBtn")).toBeVisible();
  for (const lang of ["en", "zh", "ja", "ko"]) {
    await page.locator("#topbarLangSelect").selectOption(lang);
    await expect(page.locator("html")).toHaveAttribute("lang", new RegExp("^" + lang));
    const tops = await page.locator(".bottom > button").evaluateAll(all => [...new Set(all.map(el => Math.round(el.getBoundingClientRect().top)))]);
    expect(tops, lang).toHaveLength(1);
    const cut = await page.locator("#globalMemoInput").evaluate((el: HTMLInputElement) => {
      const ctx = document.createElement("canvas").getContext("2d")!;
      ctx.font = getComputedStyle(el).font;
      return ctx.measureText(el.placeholder).width > el.clientWidth - 24;
    });
    expect(cut, lang).toBe(false);
  }
});

test("errors · saving a preference keeps an unrelated error, and a toast never covers the footer or Edit again", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 748 });
  await start(page, "&mode=fullscreen");
  await page.evaluate(() => window.bridge.fillBundle(8));
  await button(page, "Screen Capture").click();
  await page.keyboard.press("b");
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("BUNDLE_LIMIT_EXCEEDED");
  await page.locator("#topbarLangSelect").selectOption("ko");
  await expect(page.locator("html")).toHaveAttribute("lang", /^ko/);
  await expect(alert).toContainText("BUNDLE_LIMIT_EXCEEDED");
  await page.locator("#topbarLangSelect").selectOption("en");
  await page.locator("#bundleList").getByRole("button", { name: "Remove" }).first().click();
  await expect(alert).toHaveCount(0);
  await page.locator("#topbarLangSelect").blur();
  await page.keyboard.press("b");
  const toast = page.locator(".toast");
  await expect(toast).toContainText("Added to bundle");
  const [note, footer] = await Promise.all([toast.boundingBox(), page.locator(".bottom").boundingBox()]);
  expect(note!.y + note!.height).toBeLessThanOrEqual(footer!.y);
  await page.keyboard.press("Enter");
  await expect(toast).toContainText("Copied");
  const [done, again] = await Promise.all([toast.boundingBox(), page.getByRole("button", { name: /Edit again/ }).boundingBox()]);
  expect(done!.y).toBeGreaterThanOrEqual(again!.y + again!.height);
});
