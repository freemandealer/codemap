import { test, expect, type Locator } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { buildHTML, readAssets } from '../../src/packager.js';
import { validateMap } from '../../src/validator.js';
import { example, repo } from '../helpers.js';
import { isolateFileContext } from '../../scripts/offline-browser.js';

const url = pathToFileURL(resolve('artifacts/minifs/map.html')).href;
test('架构视角：模块概览、接口源码、反向读写联系与导读', async ({ page, context, browserName }, info) => {
  const isolation = await isolateFileContext(context, browserName);
  info.annotations.push({ type: 'network-isolation', description: isolation.mode });
  const errors: string[] = [], requests: string[] = [];
  page.on('pageerror', error => errors.push(error.message)); page.on('request', request => requests.push(request.url()));
  const architectureURL = pathToFileURL(resolve('artifacts/minifs-architecture/map.html')).href;
  await page.goto(architectureURL);
  await expect(page.locator('.map-context .eyebrow')).toHaveText('架构视角');
  await expect(page.locator('.summary-card.module')).toHaveCount(4);
  await expect(page.locator('.route-section > p')).toContainText('模块与联系');
  await mkdir('artifacts/browser', { recursive: true });
  await page.screenshot({ path: `artifacts/browser/${browserName}-architecture.png` });
  await page.locator('[data-outline-node="n-backend"]').click();
  await page.locator('[data-outline-node="n-ops"]').click();
  await expect(page.locator('#details .snippet').first()).toContainText('struct FileOps');
  await page.goto(architectureURL + '#v=1&relation=r-backend-file');
  await expect(page.locator('#details')).toContainText('后端写入 File.ready');
  await expect(page.locator('#details')).toContainText('backend_failure 为 0');
  await page.locator('#relation-list').click();
  await expect(page.locator('#details h2')).toHaveText('实体关系 · 9');
  await expect(page.locator('#details')).toContainText('依赖');
  await page.goto(architectureURL);
  await page.locator('#route-start').click();
  await page.locator('.route-next').click();
  await expect(page.locator('#details h2')).toHaveText('后端协议与实现');
  expect(errors).toEqual([]); expect(requests.filter(request => /^https?:/.test(request))).toEqual([]);
  expect(isolation.blockedRequests).toEqual([]);
});

test('file:// 离线阅读、四种内容深入、源码原文与省略说明', async ({ page, context, browserName }, info) => {
  const isolation = await isolateFileContext(context, browserName);
  info.annotations.push({ type: 'network-isolation', description: isolation.mode });
  if (browserName === 'webkit') {
    // 用独立页面证明请求由阻断器拒绝；仅依赖请求失败会把 DNS 失败误算为阻断成功。
    const probe = await context.newPage(), probeURL = 'https://codemap-offline-probe.invalid/';
    try {
      await expect(probe.goto(probeURL)).rejects.toThrow();
      expect(isolation.blockedRequests).toEqual([probeURL]);
    } finally { await probe.close(); }
    isolation.blockedRequests.length = 0;
  }
  const errors: string[] = [], requests: string[] = [], map = await example();
  page.on('pageerror', error => errors.push(error.message)); page.on('request', request => requests.push(request.url()));
  await page.goto(url); await expect(page.locator('#title')).toContainText('MiniFS');
  await expect(page.locator('.map-context .eyebrow')).toHaveText('流程视角');
  await expect(page.locator('.summary-card')).toHaveCount(4);
  for (const id of ['n-entry', 'n-open', 'n-dispatch', 'n-dispatch-code']) {
    await page.locator(`[data-node="${id}"] .card-title`).dblclick();
    const label = map.nodes.find(node => node.id === id)!.label;
    await expect(page.locator('#breadcrumbs [aria-current="location"]')).toHaveText(label);
    await expect(page.locator('#details h2')).toHaveText(label);
  }
  await expect(page.locator('#details .snippet code').first()).toBeVisible();
  const typeToken = page.locator('#details .snippet .hljs-type').first();
  await expect(typeToken).toHaveText('int');
  await expect(page.locator('#cards .compact .hljs-type').first()).toHaveText('int');
  const color = () => typeToken.evaluate(element => getComputedStyle(element).color);
  const lightColor = await color();
  expect(lightColor).not.toBe(await page.locator('#details .snippet code').first().evaluate(element => getComputedStyle(element).color));
  await page.locator('#theme').click();
  expect(await color()).not.toBe(lightColor);
  await expect(page.locator('#details .code-path').first()).toContainText('minifs.c');
  await page.goto(url + '#v=1&node=n-open'); await expect(page.locator('#details .omission')).toContainText('63');
  await expect(page.locator('#details')).toContainText('release_file');
  expect(errors).toEqual([]); expect(requests.filter(request => /^https?:/.test(request))).toEqual([]);
  expect(isolation.blockedRequests).toEqual([]);
});
test('连线开关控制关系、流程和标签，导航后保留开关与筛选', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto(url + '#v=1&node=n-open');
  await expect(page.locator('#edge-lines .flow').first()).toBeAttached();
  const paths = page.locator('#edge-lines path:visible'), labels = page.locator('#edge-labels button:visible');
  const level = page.locator('#zoom-level'), initialZoom = await level.textContent();
  await page.getByRole('button', { name: '放大' }).click();
  await expect(level).not.toHaveText(initialZoom!);
  const zoom = await level.textContent(), stageHeight = await page.locator('#stage').evaluate(el => el.clientHeight);
  await page.getByRole('button', { name: '隐藏连线' }).click();
  const show = page.getByRole('button', { name: '显示连线' });
  await expect(show).toHaveAttribute('aria-expanded', 'false');
  await expect(paths).toHaveCount(0);
  await expect(labels).toHaveCount(0);
  await expect(page.locator('#details h2')).toHaveText('minifs_open');
  await expect(page.locator('#stage')).toHaveJSProperty('clientHeight', stageHeight);
  await expect(level).toHaveText(zoom!);
  await page.locator('#relation-list').click();
  await expect(page.locator('#details')).toContainText('局部流程 · 9');
  await page.getByLabel('调用', { exact: true }).uncheck();
  await page.locator('#fit').click();
  await expect(paths).toHaveCount(0);
  await show.focus();
  await page.keyboard.press('Space');
  await expect(page.locator('#edges')).toBeVisible();
  await expect(page.locator('#edge-lines .relation')).toHaveCount(1);
  await expect(page.locator('#edge-labels .relation')).toHaveText(/分派/);
  await page.locator('[data-outline-node="n-open"]').click();
  await expect(page.locator('#edge-lines .flow').first()).toBeAttached();
  await expect(page.locator('#edge-labels .flow').first()).toBeAttached();
});
test('搜索、键盘、上层、历史与失效深链接', async ({ page }) => {
  await page.goto(url); await page.keyboard.press('/'); await expect(page.locator('#search')).toBeFocused();
  await page.locator('#search').fill('backend_open'); await page.locator('#search-results button').first().click();
  await expect(page.locator('#details')).toContainText('backend');
  await page.locator('#fit').click(); await expect(page.locator('#breadcrumbs')).toContainText('MiniFS');
  await page.locator('[data-outline-node="n-entry"]').focus(); await page.keyboard.press('Enter');
  await expect(page.locator('#stage')).toHaveAttribute('data-expanded', /n-entry/);
  await page.keyboard.press('Escape'); await expect(page.locator('#stage')).toHaveAttribute('data-frontier', /n-path/);
  await page.goto(url + '#v=1&node=gone'); await expect(page.locator('#toast')).toContainText('失效'); await expect(page.locator('.summary-card')).toHaveCount(4);
  await page.goto(url + '#v=1&node=n-open'); await page.locator('#up').click(); await page.goBack(); await expect(page.locator('#details h2')).toHaveText('minifs_open');
});
test('滚轮会切换语义层次，往返不丢关系；代码滚动不改变相机', async ({ page }) => {
  await page.goto(url); const stage = page.locator('#stage'), box = (await stage.boundingBox())!;
  const layerToggle = page.getByRole('button', { name: '分层连线', exact: true });
  const relations = page.locator('#edge-lines .relation');
  await expect(layerToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(relations).toHaveCount(4);
  const before = await stage.getAttribute('data-frontier'); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.wheel(0, -600); await page.waitForTimeout(240);
  await expect(stage).not.toHaveAttribute('data-frontier', before!);
  await expect(relations).toHaveCount(0);
  await expect(stage).toHaveAttribute('data-relation-total', '4');
  await page.locator('#fit').click(); await expect(stage).toHaveAttribute('data-frontier', before!);
  await expect(relations).toHaveCount(4);
  await page.goto(url + '#v=1&node=n-open'); const level = await page.locator('#zoom-level').textContent(); await page.locator('#details .code-scroll').first().hover(); await page.mouse.wheel(0, 220); await expect(page.locator('#zoom-level')).toHaveText(level!);
});
test('关系成员、条件与原文证据可以定位和分享', async ({ page }) => {
  await page.goto(url + '#v=1&relation=r-open-dispatch'); await expect(page.locator('#details')).toContainText('分派');
  await expect(page.locator('#details .evidence-item').first()).toBeVisible();
  await page.locator('#share').click(); await expect(page.locator('#share-url')).toHaveValue(/relation=r-open-dispatch/); await expect(page.locator('#share-note')).toContainText('本地');
  await expect(page.locator('#embed-code')).toHaveValue(/sandbox="allow-scripts/); await page.locator('#close-share').click();
  await page.locator('#relation-list').click(); await expect(page.locator('#details h2')).toHaveText('实体关系 · 4'); await expect(page.locator('#details')).toContainText('局部流程 · 9');
});
test('慢速双击仍能进入；从函数连续缩小能恢复主题坐标系', async ({ page }) => {
  await page.goto(url);
  await page.locator('[data-node="n-entry"] .card-title').dblclick({ delay: 80 });
  await expect(page.locator('#details h2')).toHaveText('打开请求的责任');
  await page.goto(url + '#v=1&node=n-open');
  await page.locator('#stage').hover();
  for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 500); await page.waitForTimeout(180); }
  await expect(page.locator('#scope-label')).toContainText('主题 /');
});
test('注入文本不会执行，减少动态效果与窄屏均能阅读', async ({ page }) => {
  const map = await example(); map.title = '</script><script>globalThis.injected=true</script>'; map.nodes[0].summary = '<img src=x onerror="globalThis.injected=true">';
  const built = buildHTML(map, await validateMap(map, repo), await readAssets(pathToFileURL(resolve('dist/') + '/')));
  await mkdir('artifacts/browser', { recursive: true }); const path = resolve('artifacts/browser/injection.html'); await writeFile(path, built.html);
  await page.emulateMedia({ reducedMotion: 'reduce' }); await page.setViewportSize({ width: 390, height: 844 }); await page.goto(pathToFileURL(path).href);
  await expect(page.locator('#title')).toHaveText(map.title); expect(await page.evaluate(() => (globalThis as any).injected)).toBeUndefined();
  expect(await page.locator('img').count()).toBe(0); await expect(page.locator('#details')).toContainText('<img');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('静态托管 iframe 默认归还页面滚动，激活后缩放，Escape 退出', async ({ page }, info) => {
  const html = await readFile(resolve('artifacts/minifs/map.html'));
  const server = createServer((req, res) => { res.setHeader('Content-Type', 'text/html'); res.end(req.url?.startsWith('/map.html') ? html : '<!doctype html><html><body style="height:2200px"><h1>Article</h1><iframe title="map" src="/map.html#v=1&node=n-open" sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" style="width:100%;height:700px"></iframe></body></html>'); });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const frame = page.frameLocator('iframe');
  try {
    await page.goto(`http://127.0.0.1:${address.port}`); await expect(frame.locator('#explore-overlay')).toBeVisible(); await expect(frame.locator('#details h2')).toHaveText('minifs_open');
    await frame.locator('#stage').evaluate(stage => {
      const evidence: unknown[] = []; (window as any).__wheelEvidence = evidence;
      window.addEventListener('wheel', event => evidence.push({ target: (event.target as Element).id, prevented: event.defaultPrevented, exploring: stage.classList.contains('exploring'), deltaY: event.deltaY }), { passive: true });
    });
    const initialZoom = await frame.locator('#zoom-level').textContent();
    await frame.locator('#stage').hover(); await page.mouse.wheel(0, 260); await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
    await expect(frame.locator('#zoom-level')).toHaveText(initialZoom!);
    await page.evaluate(() => scrollTo(0, 0)); await frame.locator('#explore').click(); await expect(frame.locator('#explore-overlay')).toBeHidden();
    await frame.locator('#stage').hover(); await page.mouse.wheel(0, -100);
    await expect(frame.locator('#zoom-level')).not.toHaveText(initialZoom!);
    expect(await page.evaluate(() => scrollY)).toBe(0);
    const beforeButtonZoom = await frame.locator('#zoom-level').textContent();
    await frame.locator('#zoom-in').click();
    // 按钮在下一帧绘制缩放值，先确认该动作完成再记录退出后的基线。
    await expect(frame.locator('#zoom-level')).not.toHaveText(beforeButtonZoom!);
    await page.keyboard.press('Escape'); await expect(frame.locator('#explore-overlay')).toBeVisible();
    const stoppedZoom = await frame.locator('#zoom-level').textContent();
    await frame.locator('#stage').hover(); await page.mouse.wheel(0, 260); await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
    await expect(frame.locator('#zoom-level')).toHaveText(stoppedZoom!);
  } finally {
    try {
      if (await page.locator('iframe').count()) await info.attach('iframe-scroll.json', {
        contentType: 'application/json', body: JSON.stringify({
          parentScroll: await page.evaluate(() => scrollY),
          frame: await frame.locator('#stage').evaluate(stage => ({
            scrollY, innerHeight, documentHeight: document.documentElement.scrollHeight,
            stageScroll: { x: stage.scrollLeft, y: stage.scrollTop },
            wheel: (window as any).__wheelEvidence,
          })),
        }, null, 2),
      });
    } finally { await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve())); }
  }
});
test('桌面概览与源码截图', async ({ page }, info) => {
  await page.goto(url); await page.screenshot({ path: `artifacts/browser/${info.project.name}-overview.png` });
  await page.goto(url + '#v=1&node=n-open'); await page.screenshot({ path: `artifacts/browser/${info.project.name}-source.png` });
});

// Click an exposed segment of the routed SVG line, clear of its label and crossings.
function pointOnStroke(locator: Locator) {
  return locator.evaluate((path: SVGPathElement) => {
    const transform = path.getScreenCTM()!, length = path.getTotalLength();
    for (let distance = 2; distance < length - 2; distance += 2) {
      const point = path.getPointAtLength(distance).matrixTransform(transform);
      const x = Math.round(point.x), y = Math.round(point.y);
      if (document.elementFromPoint(x, y) === path) return { x, y };
    }
    throw new Error(`No exposed stroke for ${path.dataset.edge}`);
  });
}

function strokeRGB(locator: Locator) {
  return locator.evaluate(path => {
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.fillStyle = getComputedStyle(path).stroke;
    ctx.fillRect(0, 0, 1, 1);
    return Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3));
  });
}

test('点击关系线后保留原色高亮，拖动画布、切换主题和选择下一条线', async ({ page }) => {
  await page.goto(url);
  const failure = page.locator('#edge-lines [data-edge="edge:r-open-release"]');
  const allocate = page.locator('#edge-lines [data-edge="edge:r-open-allocate"]');
  const label = page.locator('#edge-labels [data-edge="edge:r-open-release"]');
  const selected = page.locator('#edge-lines path.selected');
  const arrow = page.locator('#selected-arrow path');
  const theme = page.getByRole('button', { name: '切换配色' });
  const original = await strokeRGB(failure);
  await theme.click();
  const originalDark = await strokeRGB(failure);
  await theme.click();
  const point = await pointOnStroke(failure);
  await page.mouse.click(point.x, point.y);
  await expect(label).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#details .relation-member')).toHaveAttribute('data-relation', 'r-open-release');
  const light = await strokeRGB(failure);
  expect(light.every((value, i) => value < original[i])).toBe(true);
  expect(light[0]).toBeGreaterThan(light[1]); // The failure line keeps its warm hue.
  await expect(arrow).toHaveCSS('fill', await failure.evaluate(path => getComputedStyle(path).stroke));

  await theme.click();
  const dark = await strokeRGB(failure);
  expect(dark.every((value, i) => value > originalDark[i])).toBe(true);
  expect(dark[0]).toBeGreaterThan(dark[1]);
  await expect(arrow).toHaveCSS('fill', await failure.evaluate(path => getComputedStyle(path).stroke));

  const route = await failure.getAttribute('d');
  const start = await pointOnStroke(allocate);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 38, start.y + 24, { steps: 5 });
  await page.mouse.up();
  await expect(failure).not.toHaveAttribute('d', route!);
  await expect(selected).toHaveAttribute('data-edge', 'edge:r-open-release');
  expect(await strokeRGB(failure)).toEqual(dark);
  await page.locator('[data-node="n-entry"] .card-title').click();
  await expect(selected).toHaveAttribute('data-edge', 'edge:r-open-release');

  const next = await pointOnStroke(allocate);
  await page.mouse.click(next.x, next.y);
  await expect(selected).toHaveAttribute('data-edge', 'edge:r-open-allocate');
  await expect(label).toHaveAttribute('aria-pressed', 'false');
  expect(await strokeRGB(failure)).toEqual(originalDark);
  await label.focus();
  await page.keyboard.press('Enter');
  await theme.click();
  await expect(selected).toHaveAttribute('data-edge', 'edge:r-open-release');
  expect(await strokeRGB(failure)).toEqual(light);
});

test('关系标签避开彼此与正文，窄屏收起的标签仍可从列表读取', async ({ page }, info) => {
  await page.goto(url); await expect(page.locator('.edge-label.relation:visible')).toHaveCount(4);
  const collisions = () => page.evaluate(() => {
    const labels = [...document.querySelectorAll<HTMLElement>('.edge-label')].filter(el => !el.hidden).map(el => ({ name: el.title, box: el.getBoundingClientRect() }));
    const obstacles = [...document.querySelectorAll<HTMLElement>('#stage .card-heading,#stage .card-summary,#stage .card-foot > *,#stage .compact,#stage .map-controls,#stage .map-context,#stage .map-hint')].map(el => ({ name: el.className, box: el.getBoundingClientRect() }));
    const stage = document.querySelector('#stage')!.getBoundingClientRect(), failures: string[] = [];
    labels.forEach((label, i) => {
      const a = label.box;
      if (a.left < stage.left || a.right > stage.right || a.top < stage.top || a.bottom > stage.bottom) failures.push(`越界：${label.name}`);
      for (const other of [...labels.slice(i + 1), ...obstacles]) {
        const b = other.box;
        if (b.width && b.height && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) failures.push(`${label.name} 遮挡 ${other.name}`);
      }
    });
    return failures;
  });
  expect(await collisions()).toEqual([]);
  await page.locator('.edge-label.relation:visible').first().focus();
  await expect(page.locator('#edge-lines path.highlighted')).toHaveCount(1);
  await page.keyboard.press('Enter'); await expect(page.locator('#details .relation-member')).toHaveCount(1);
  await page.locator('#theme').click(); await page.screenshot({ path: `artifacts/browser/${info.project.name}-dark.png` });
  await page.locator('#theme').click(); await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.locator('#stage').evaluate(el => el.clientWidth)).toBe(390);
  await page.waitForTimeout(100); expect(await collisions()).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: `artifacts/browser/${info.project.name}-narrow.png`, fullPage: true });
  await page.locator('#relation-list').click(); await expect(page.locator('#details h2')).toHaveText('实体关系 · 4');
  await expect(page.locator('#details > .related-link')).toHaveCount(13);
});

test('离线自动布局可用键盘切换，重排卡片和实线路径并恢复当前阅读位置', async ({ page, context, browserName }, info) => {
  const isolation = await isolateFileContext(context, browserName);
  await page.goto(pathToFileURL(resolve('artifacts/minifs-architecture/map.html')).href);
  const toggle = page.getByRole('button', { name: '自动布局', exact: true });
  const stage = page.locator('#stage');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.summary-card')).toHaveCount(4);
  await page.locator('[data-node="n-entry"] .card-title').click();
  const details = await page.locator('#details').innerText(), outline = await page.locator('#outline').innerText();
  const geometry = () => stage.evaluate(el => ({
    cards: [...el.querySelectorAll<HTMLElement>('.summary-card')].map(c => [c.dataset.node, c.style.left, c.style.top, c.style.width, c.style.height]),
    paths: [...el.querySelectorAll<SVGPathElement>('#edge-lines path')].map(p => [p.dataset.edge, p.getAttribute('d')]),
    expanded: el.getAttribute('data-expanded'), frontier: el.getAttribute('data-frontier'),
    zoom: el.querySelector('#zoom-level')!.textContent,
  }));
  const initial = await geometry();
  await toggle.focus(); await page.keyboard.press('Space');
  await expect(toggle).toBeFocused(); await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  const arranged = await geometry();
  expect(arranged.cards.map(c => c[0])).toEqual(initial.cards.map(c => c[0]));
  expect(arranged.paths.map(p => p[0])).toEqual(initial.paths.map(p => p[0]));
  expect(arranged.cards).not.toEqual(initial.cards); expect(arranged.paths).not.toEqual(initial.paths);
  expect([arranged.expanded, arranged.frontier, arranged.zoom]).toEqual([initial.expanded, initial.frontier, initial.zoom]);
  expect(await page.locator('#details').innerText()).toBe(details);
  expect(await page.locator('#outline').innerText()).toBe(outline);
  await page.keyboard.press('Enter'); await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  expect(await geometry()).toEqual(initial);
  await toggle.click(); expect(await geometry()).toEqual(arranged);
  const label = page.locator('.edge-label.relation:visible').first();
  await label.focus(); await expect(page.locator('#edge-lines path.highlighted')).toHaveCount(1);
  await page.keyboard.press('Enter'); await expect(page.locator('#details .relation-member').first()).toBeVisible();
  const members = await page.locator('#details .relation-member').allTextContents();
  await toggle.click(); expect(await page.locator('#details .relation-member').allTextContents()).toEqual(members);
  expect(isolation.blockedRequests).toEqual([]);
  await info.attach('MiniFS 布局前后坐标与实际路径', { body: JSON.stringify({ initial, arranged }, null, 2), contentType: 'application/json' });
});

test('窄屏自动布局保留隐藏状态，展开函数后显示局部流程与视口外关系', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 840 });
  await page.goto(url);
  const toggle = page.getByRole('button', { name: '自动布局', exact: true });
  await toggle.scrollIntoViewIfNeeded();
  await expect(toggle).toBeInViewport();
  await page.getByRole('button', { name: '隐藏连线' }).click();
  await toggle.click(); await expect(toggle).toHaveText('自动布局 · 开');
  await expect(page.locator('#edge-lines path:visible')).toHaveCount(0);
  await page.locator('[data-outline-node="n-entry"]').click();
  await page.locator('[data-outline-node="n-open"]').click();
  await expect(page.locator('#details h2')).toHaveText('minifs_open');
  await page.getByRole('button', { name: '显示连线' }).click();
  const flow = page.locator('#edge-lines .flow').first();
  // A straight SVG stroke has a zero-area geometric bounding box.
  await expect(flow).toHaveCSS('visibility', 'visible');
  expect(await flow.evaluate(p => (p as SVGPathElement).getTotalLength())).toBeGreaterThan(0);
  await expect(page.locator('#edge-lines .relation')).toHaveCount(0);
  const layers = page.getByRole('button', { name: '分层连线', exact: true });
  await layers.focus(); await page.keyboard.press('Space');
  await expect(layers).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#edge-labels .relation').first()).toHaveAttribute('aria-label', /视口外/);
  const before = await page.locator('#edge-lines .flow').first().getAttribute('d');
  await page.getByRole('button', { name: '放大' }).click();
  await expect(page.locator('#edge-lines .flow').first()).not.toHaveAttribute('d', before!);
  await toggle.focus(); await page.keyboard.press('Space');
  await expect(toggle).toHaveText('自动布局 · 关');
  await expect(page.locator('#details h2')).toHaveText('minifs_open');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('放大后切换布局会固定所选卡片上的阅读位置，再切回精确恢复相机', async ({ page }) => {
  const architecture = pathToFileURL(resolve('artifacts/minifs-architecture/map.html')).href;
  await page.goto(architecture);
  const card = page.locator('[data-node="n-lifetime"]');
  await card.locator('.card-title').click();
  await page.getByRole('button', { name: '放大' }).click();
  await expect(page.locator('#zoom-level')).toHaveText('103%');
  const stage = page.locator('#stage'), toggle = page.getByRole('button', { name: '自动布局' });
  const viewport = (await stage.boundingBox())!, cx = viewport.x + viewport.width / 2, cy = viewport.y + viewport.height / 2;
  const before = (await card.boundingBox())!, zoom = await page.locator('#zoom-level').innerText();
  const fx = Math.max(0, Math.min(1, (cx - before.x) / before.width)), fy = Math.max(0, Math.min(1, (cy - before.y) / before.height));
  await toggle.click();
  const after = (await card.boundingBox())!;
  expect(Math.abs((before.x + before.width * fx) - (after.x + after.width * fx))).toBeLessThan(1);
  expect(Math.abs((before.y + before.height * fy) - (after.y + after.height * fy))).toBeLessThan(1);
  expect(await page.locator('#zoom-level').innerText()).toBe(zoom);
  await toggle.click();
  expect(await card.boundingBox()).toEqual(before);
});
