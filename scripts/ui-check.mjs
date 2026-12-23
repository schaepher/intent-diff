#!/usr/bin/env node
// 浏览器自检：验证渲染页的切换/深链/sticky/移动端/高亮/离线性与 VS Code 链接。
// 依赖 playwright（npm i playwright；浏览器需已安装）。
// 用法: node scripts/ui-check.mjs [review.html]
//      PLAYWRIGHT_CHANNEL=chrome|msedge 复用本机已安装浏览器（不设置则用 Playwright 自带版本）。

import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const target = path.resolve(root, process.argv[2] || '.tmp/demo/out/review.html');

if (!fs.existsSync(target)) {
  console.error(`找不到 ${target}；先运行 examples/demo/run.sh`);
  process.exit(2);
}

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  console.error('未找到 playwright：npm i playwright（或用 npx 安装后重试）');
  process.exit(2);
}

const failures = [];
function check(name, cond, detail) {
  if (!cond) failures.push(`${name}${detail ? ': ' + detail : ''}`);
}

const channel = process.env.PLAYWRIGHT_CHANNEL || '';
let browser;
try {
  browser = await chromium.launch(channel ? { channel } : {});
} catch (e) {
  console.error(`启动浏览器失败${channel ? `（PLAYWRIGHT_CHANNEL=${channel}）` : ''}: ${e.message}`);
  console.error('可设置 PLAYWRIGHT_CHANNEL=chrome 或 msedge 复用本机浏览器；不设置则使用 Playwright 自带浏览器。');
  process.exit(2);
}
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const net = [];
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
page.on('request', (r) => {
  if (!r.url().startsWith('file://') && !r.url().startsWith('data:')) net.push(r.url());
});

const url = pathToFileURL(target).href;
await page.goto(url);
await page.waitForTimeout(300);

const first = await page.evaluate(() => ({
  chains: Array.from(document.querySelectorAll('[data-chain-section]')).map((s) => s.getAttribute('data-chain-section')),
  activeChain: document.querySelector('[data-chain-section]:not([hidden])')?.getAttribute('data-chain-section'),
  activeIntent: document.querySelector('.timeline-node.is-active')?.getAttribute('data-intent'),
  sticky: getComputedStyle(document.querySelector('.intent-timeline')).position,
  panels: document.querySelectorAll('[data-panel]').length,
  rows: document.querySelectorAll('table.diff tbody tr').length,
  tokens: document.querySelectorAll('td.code span[class^="tok-"]').length,
}));
check('至少一条链', first.chains.length >= 1, JSON.stringify(first));
check('默认激活第一条链', !!first.activeChain);
check('默认激活第一个意图', !!first.activeIntent);
check('状态机 sticky', first.sticky === 'sticky', first.sticky);
check('两列 diff 已渲染', first.rows > 0, String(first.rows));
check('语法高亮已生效', first.tokens > 0, String(first.tokens));
check('无外部网络请求', net.length === 0, net.join(', '));

const nodes = await page.$$eval('.timeline-node', (ns) => ns.map((n) => n.getAttribute('data-intent')));
if (nodes.length > 1) {
  await page.click(`.timeline-node[data-intent="${nodes[1]}"] .node-btn`);
  await page.waitForTimeout(200);
  const after = await page.evaluate(() => ({
    active: document.querySelector('.timeline-node.is-active')?.getAttribute('data-intent'),
    hash: location.hash,
    passed: document.querySelectorAll('.timeline-node.is-passed').length,
    current: document.querySelector('.timeline-node.is-active .node-btn')?.getAttribute('aria-current'),
  }));
  check('点击节点切换意图', after.active === nodes[1], after.active);
  check('hash 写入', after.hash === `#${encodeURIComponent(first.activeChain)}/${encodeURIComponent(nodes[1])}`, after.hash);
  check('已过节点高亮', after.passed >= 1, String(after.passed));
  check('aria-current=step', after.current === 'step', String(after.current));

  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(200);
  if (nodes.length > 2) {
    const key = await page.evaluate(() => document.querySelector('.timeline-node.is-active')?.getAttribute('data-intent'));
    check('方向键切换意图', key === nodes[2], String(key));
  }
}

// 深链
await page.goto(`${url}#${encodeURIComponent(first.activeChain)}/${encodeURIComponent(nodes[0])}/1`);
await page.waitForTimeout(300);
const deep = await page.evaluate(() => ({
  active: document.querySelector('.timeline-node.is-active')?.getAttribute('data-intent'),
  visibleChanges: Array.from(document.querySelectorAll('[data-panel]:not([hidden]) [data-change-index]')).length,
}));
check('深链定位意图', deep.active === nodes[0], String(deep.active));
check('深链下 change 可见', deep.visibleChanges >= 1, String(deep.visibleChanges));

// sticky 实际滚动
await page.evaluate(() => window.scrollTo(0, 300));
await page.waitForTimeout(150);
const stickyTop = await page.evaluate(() => Math.round(document.querySelector('.intent-timeline').getBoundingClientRect().top));
check('滚动后状态机仍贴顶', stickyTop === 0, String(stickyTop));
await page.evaluate(() => window.scrollTo(0, 0));

// 移动端
await page.setViewportSize({ width: 420, height: 800 });
await page.waitForTimeout(200);
const mobile = await page.evaluate(() => ({
  toggle: getComputedStyle(document.querySelector('.nav-toggle')).display !== 'none',
  sidebarLeft: Math.round(document.querySelector('.sidebar').getBoundingClientRect().left),
}));
check('移动端汉堡按钮出现', mobile.toggle);
check('移动端抽屉默认收起', mobile.sidebarLeft < 0, String(mobile.sidebarLeft));
await page.click('.nav-toggle');
await page.waitForTimeout(300);
const opened = await page.evaluate(() => ({
  open: document.body.classList.contains('sidebar-open'),
  left: Math.round(document.querySelector('.sidebar').getBoundingClientRect().left),
}));
check('汉堡展开抽屉', opened.open && opened.left === 0, JSON.stringify(opened));

// 折叠 / 大评审：用内置二进制生成合成页面（无 repo 依赖）。
const bin = path.join(root, 'bin/intent-review');
if (fs.existsSync(bin)) {
  const dir = path.join(root, '.tmp', 'ui-check');
  fs.mkdirSync(dir, { recursive: true });
  const longLines = [];
  for (let i = 1; i <= 20; i++) longLines.push({ type: 'context', content: `line ${i}` });
  longLines[10] = { type: 'del', content: 'old line' };
  longLines[11] = { type: 'add', content: 'new line' };
  const synth = {
    schema_version: '1.0',
    meta: { title: '折叠自检', base_commit: 'deadbeef', head_ref: 'main' },
    chains: [{
      id: 'c1', title: '链一',
      intents: [{
        id: 'i1', title: '长上下文', summary: '折叠',
        changes: [{
          file: 'a.go', location: '长块', business_explanation: '折叠自检',
          old_start: 1, new_start: 1, lines: longLines,
        }],
      }],
    }],
  };
  const synthJson = path.join(dir, 'fold.json');
  const foldHtml = path.join(dir, 'fold.html');
  const largeHtml = path.join(dir, 'large.html');
  fs.writeFileSync(synthJson, JSON.stringify(synth));
  execFileSync(bin, ['render', synthJson, '-o', foldHtml]);
  execFileSync(bin, ['render', synthJson, '-o', largeHtml, '--max-lines', '5']);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(pathToFileURL(foldHtml).href);
  await page.waitForTimeout(200);
  const fold = await page.evaluate(() => ({
    buttons: document.querySelectorAll('.fold-toggle').length,
    hidden: Array.from(document.querySelectorAll('table.diff tbody tr')).filter((r) => r.hidden).length,
  }));
  check('长 context 生成折叠按钮', fold.buttons >= 2, JSON.stringify(fold));
  check('折叠隐藏中间 context', fold.hidden > 0, String(fold.hidden));
  await page.click('.fold-toggle');
  await page.waitForTimeout(100);
  const unfolded = await page.evaluate(() => ({
    hidden: Array.from(document.querySelectorAll('table.diff tbody tr')).filter((r) => r.hidden).length,
    label: document.querySelector('.fold-toggle')?.textContent || '',
  }));
  check('点击展开折叠行', unfolded.hidden < fold.hidden, JSON.stringify(unfolded));
  check('展开后按钮变为收起', unfolded.label.startsWith('收起'), unfolded.label);

  await page.goto(pathToFileURL(largeHtml).href);
  await page.waitForTimeout(200);
  const large = await page.evaluate(() => ({
    badge: !!document.querySelector('.large-badge'),
    details: document.querySelectorAll('details.panel-details').length,
    open: document.querySelector('details.panel-details')?.open,
  }));
  check('大评审显示徽标', large.badge, JSON.stringify(large));
  check('大评审内容折叠 details', large.details >= 1, String(large.details));
  check('当前意图 details 展开', large.open === true, String(large.open));

  // 源码链接：--source-root 生成 vscode://file/；特殊字符编码；点击不启动编辑器。
  const srcDir = path.join(dir, 'src');
  const specialRel = '源码/页面 说明#1?.go';
  fs.mkdirSync(path.join(srcDir, '源码'), { recursive: true });
  fs.writeFileSync(path.join(srcDir, '源码', '页面 说明#1?.go'), 'package main\nvar X = 1\n');
  const linkDoc = {
    schema_version: '1.0',
    meta: { title: '链接自检', base_commit: 'deadbeef', head_ref: 'main' },
    chains: [{
      id: 'c1', title: '链一',
      intents: [{
        id: 'i1', title: '新增页面', summary: '链接',
        changes: [{
          file: specialRel, location: '开头', business_explanation: '链接自检',
          new_file: true, old_start: 0, new_start: 1,
          lines: [{ type: 'add', content: 'package main' }, { type: 'add', content: 'var X = 1' }],
        }],
      }],
    }],
  };
  const linkJson = path.join(dir, 'link.json');
  const linkHtml = path.join(dir, 'link.html');
  fs.writeFileSync(linkJson, JSON.stringify(linkDoc));
  execFileSync(bin, ['render', linkJson, '-o', linkHtml, '--source-root', srcDir]);

  await page.goto(pathToFileURL(linkHtml).href);
  await page.waitForTimeout(200);
  const linkInfo = await page.evaluate(() => {
    const a = document.querySelector('.change-file .file-link');
    if (!a) return null;
    a.addEventListener('click', (e) => { e.preventDefault(); window.__vscodeTarget = a.getAttribute('href'); });
    return {
      href: a.getAttribute('href') || '',
      text: (a.textContent || '').trim(),
      missing: a.classList.contains('is-missing'),
      visible: a.offsetParent !== null,
    };
  });
  check('文件链接存在且可见', !!linkInfo && linkInfo.visible, JSON.stringify(linkInfo));
  check('文件链接使用 vscode://file/', !!linkInfo && linkInfo.href.startsWith('vscode://file/'), linkInfo && linkInfo.href);
  check('中文/空格/#/? 已 URI 编码',
    !!linkInfo && linkInfo.href.includes('%E6%BA%90%E7%A0%81') && linkInfo.href.includes('%20') &&
      linkInfo.href.includes('%23') && linkInfo.href.includes('%3F'), linkInfo && linkInfo.href);
  check('链接文本保持原文件名', !!linkInfo && linkInfo.text === specialRel, linkInfo && linkInfo.text);
  check('本地存在的源码不标记 is-missing', !!linkInfo && !linkInfo.missing, JSON.stringify(linkInfo));
  const beforeClick = page.url();
  await page.click('.change-file .file-link');
  await page.waitForTimeout(150);
  const captured = await page.evaluate(() => window.__vscodeTarget || '');
  check('点击捕获 vscode:// 目标地址', !!linkInfo && captured === linkInfo.href, captured);
  check('点击不跳转页面（不启动编辑器）', page.url() === beforeClick, page.url());
  const lineHref = await page.evaluate(() => document.querySelector('.ln-link')?.getAttribute('href') || '');
  check('行号链接定位同一源码根', lineHref.startsWith('vscode://file/') && lineHref.includes('%E6%BA%90%E7%A0%81'), lineHref);

  // 全局意图树：允许分叉、跨链；点树入口显示树，点节点回到对应链意图。
  const treeChange = (file) => ([{
    file, location: 'x', business_explanation: '树自检',
    old_start: 1, new_start: 1,
    lines: [{ type: 'context', content: 'a' }],
  }]);
  const treeDoc = {
    schema_version: '1.0',
    meta: { title: '树自检', base_commit: 'deadbeef', head_ref: 'main' },
    chains: [
      { id: 'c1', title: '链一', intents: [
        { id: 'i1', title: '入口', summary: '入口', changes: treeChange('a.go') },
        { id: 'i2', title: '实现', summary: '实现', parent: 'c1/i1', changes: treeChange('b.go') },
        { id: 'i3', title: '分支', summary: '分支', parent: 'c1/i1', changes: treeChange('c.go') },
      ] },
      { id: 'c2', title: '链二', intents: [
        { id: 'j1', title: '跨链', summary: '跨链', parent: 'c1/i2', changes: treeChange('d.go') },
      ] },
    ],
  };
  const treeJson = path.join(dir, 'tree.json');
  const treeHtml = path.join(dir, 'tree.html');
  fs.writeFileSync(treeJson, JSON.stringify(treeDoc));
  execFileSync(bin, ['render', treeJson, '-o', treeHtml]);

  await page.goto(pathToFileURL(treeHtml).href);
  await page.waitForTimeout(200);
  const treeInit = await page.evaluate(() => ({
    button: !!document.querySelector('.tree-item'),
    sectionHidden: document.querySelector('[data-tree-section]').hidden,
    activeChain: document.querySelector('[data-chain-section]:not([hidden])')?.getAttribute('data-chain-section'),
    nodes: document.querySelectorAll('[data-tree-section] [data-tree-node]').length,
    synthetic: !!document.querySelector('[data-tree-section] [data-tree-synthetic]'),
    firstNodeIsRoot: !!document.querySelector('[data-tree-section] [data-tree-node]:first-child[data-tree-synthetic]'),
  }));
  check('存在全局意图树入口', treeInit.button);
  check('默认仍显示第一条链', treeInit.activeChain === 'c1');
  check('意图树初始隐藏', treeInit.sectionHidden);
  check('意图树包含固定根 + 全部意图（含跨链）', treeInit.nodes === 5 && treeInit.synthetic, String(treeInit.nodes));
  check('固定根节点在最顶部', treeInit.firstNodeIsRoot);

  await page.click('.tree-item');
  await page.waitForTimeout(200);
  const treeOn = await page.evaluate(() => ({
    visible: !document.querySelector('[data-tree-section]').hidden,
    chainsHidden: Array.from(document.querySelectorAll('[data-chain-section]')).every((s) => s.hidden),
    hash: location.hash,
    active: document.querySelector('.tree-item').classList.contains('is-active'),
  }));
  check('点击树入口显示全局意图树', treeOn.visible && treeOn.chainsHidden && treeOn.active, JSON.stringify(treeOn));
  check('树视图写入 #tree', treeOn.hash === '#tree', treeOn.hash);

  await page.click('.tree-link[href="#c1/i2/1"]');
  await page.waitForTimeout(250);
  const jumped = await page.evaluate(() => ({
    treeHidden: document.querySelector('[data-tree-section]').hidden,
    chain: document.querySelector('[data-chain-section]:not([hidden])')?.getAttribute('data-chain-section'),
    active: document.querySelector('.timeline-node.is-active')?.getAttribute('data-intent'),
  }));
  check('树节点跳转到对应链意图', jumped.treeHidden && jumped.chain === 'c1' && jumped.active === 'i2', JSON.stringify(jumped));

  await page.goto(`${pathToFileURL(treeHtml).href}#tree`);
  await page.waitForTimeout(200);
  const deepTree = await page.evaluate(() => !document.querySelector('[data-tree-section]').hidden);
  check('深链 #tree 直接打开意图树', deepTree);

  // 宽意图树：横向几十个节点按实际宽度展开（不挤压），可拖动画布平移。
  const wideIntents = [];
  for (let i = 1; i <= 30; i++) {
    wideIntents.push({
      id: 'w' + i, title: '意图 ' + i, summary: '说明 ' + i,
      ...(i === 1 ? {} : { parent: 'c1/w1' }),
      changes: treeChange('wide' + i + '.go'),
    });
  }
  const wideDoc = {
    schema_version: '1.0',
    meta: { title: '宽树自检', base_commit: 'deadbeef', head_ref: 'main' },
    chains: [{ id: 'c1', title: '链一', intents: wideIntents }],
  };
  const wideJson = path.join(dir, 'wide-tree.json');
  const wideHtml = path.join(dir, 'wide-tree.html');
  fs.writeFileSync(wideJson, JSON.stringify(wideDoc));
  execFileSync(bin, ['render', wideJson, '-o', wideHtml]);
  await page.goto(`${pathToFileURL(wideHtml).href}#tree`);
  await page.waitForTimeout(200);
  const wideLayout = await page.evaluate(() => {
    const canvas = document.querySelector('.tree-canvas');
    const cr = canvas.getBoundingClientRect();
    const cards = Array.from(document.querySelectorAll('.tree-canvas .tree-card'));
    const root = document.querySelector('.tree-root-card').getBoundingClientRect();
    const widths = Array.from(new Set(cards.map((c) => Math.round(c.getBoundingClientRect().width))));
    canvas.scrollLeft = 0;
    const childCards = Array.from(document.querySelectorAll('.tree-children .tree-card'));
    const minLeft = Math.min(...childCards.map((c) => c.getBoundingClientRect().left));
    return {
      clientWidth: canvas.clientWidth,
      scrollWidth: canvas.scrollWidth,
      widths,
      minLeft,
      canvasLeft: cr.left,
      rootCenter: root.left + root.width / 2,
      canvasCenter: cr.left + cr.width / 2,
      scrollLeft: canvas.scrollLeft,
    };
  });
  check('宽意图树横向可滚动', wideLayout.scrollWidth > wideLayout.clientWidth,
    JSON.stringify(wideLayout));
  check('意图节点按实际宽度渲染（不被挤压）',
    wideLayout.widths.length === 1 && wideLayout.widths[0] === 280, JSON.stringify(wideLayout.widths));
  check('宽树最左侧节点可达（无左侧裁切）',
    wideLayout.minLeft >= wideLayout.canvasLeft, JSON.stringify(wideLayout));
  await page.goto(`${pathToFileURL(wideHtml).href}#tree`);
  await page.waitForTimeout(200);
  const centered = await page.evaluate(() => {
    const canvas = document.querySelector('.tree-canvas');
    const cr = canvas.getBoundingClientRect();
    const root = document.querySelector('.tree-root-card').getBoundingClientRect();
    return {
      rootCenter: Math.round(root.left + root.width / 2),
      canvasCenter: Math.round(cr.left + cr.width / 2),
      scrollLeft: canvas.scrollLeft,
    };
  });
  check('宽树初始视图居中显示项目根节点',
    Math.abs(centered.rootCenter - centered.canvasCenter) <= 2 && centered.scrollLeft > 0,
    JSON.stringify(centered));
  const dragBefore = await page.evaluate(() => {
    const canvas = document.querySelector('.tree-canvas');
    const link = document.querySelector('.tree-children .tree-link');
    link.scrollIntoView({ block: 'center', inline: 'center' });
    return { scrollLeft: canvas.scrollLeft, hash: location.hash };
  });
  const linkBox = await page.locator('.tree-children .tree-link').first().boundingBox();
  await page.mouse.move(linkBox.x + linkBox.width / 2, linkBox.y + linkBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(linkBox.x + linkBox.width / 2 - 300, linkBox.y + linkBox.height / 2, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(100);
  const dragAfter = await page.evaluate(() => ({
    scrollLeft: document.querySelector('.tree-canvas').scrollLeft,
    hash: location.hash,
    treeVisible: !document.querySelector('[data-tree-section]').hidden,
  }));
  check('拖动意图树画布可横向平移',
    dragAfter.scrollLeft > dragBefore.scrollLeft + 200, JSON.stringify({ dragBefore, dragAfter }));
  check('拖动后松手不误触节点跳转',
    dragAfter.hash === dragBefore.hash && dragAfter.treeVisible, JSON.stringify(dragAfter));
  await page.locator('.tree-canvas .tree-link').first().click();
  await page.waitForTimeout(200);
  const afterDragClick = await page.evaluate(() => ({
    treeHidden: document.querySelector('[data-tree-section]').hidden,
    chain: document.querySelector('[data-chain-section]:not([hidden])')?.getAttribute('data-chain-section'),
  }));
  check('拖动后正常点击节点仍可跳转',
    afterDragClick.treeHidden && afterDragClick.chain === 'c1', JSON.stringify(afterDragClick));
}

check('无页面 JS 错误', pageErrors.length === 0, pageErrors.join(' | '));

await browser.close();

if (failures.length) {
  console.error('ui-check 失败:');
  for (const f of failures) console.error(' - ' + f);
  process.exit(1);
}
console.log(`ui-check: ok (${target})`);
