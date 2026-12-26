# 以太坠落 · QA 交接

## 1. 当前总目标与验收标准

**新任务尚未实施**。在已通过验证的四项体验打磨基础上，接入可选 GLB 骨骼动画和独立的程序化模型，完成角色、三首领、动态刀光、定向受击与分层音效升级，补足对应单元与浏览器场景断言后跑通 `npm run test && npm run build && npm run test:browser`。

上一阶段目标（已通过）如下。

在现有六维升级基础上，完成幻影与巨像的造型和预警、连战波间单枚治疗、商店和祭坛圆形圣殿、六敌人与祝福收藏四项打磨，并使单元、构建、Chrome 全链路回归全部通过。

## 2. 已完成改动清单

本节记录的是上一阶段。新任务仅完成交接与现状核对，未开始代码重构，不要把 65 项旧测试通过视作新需求通过。

基线为 `60945d3`，此前六维升级已在该提交中。最新变更保留在工作区，未提交。具体路径如下。

```text
src/atmosphere.ts
src/challenges.ts
src/game.ts
src/hud.ts
src/levels.ts
src/menus.ts
src/models.ts
src/opponents.ts
src/progression.ts
src/save.ts
src/scenery.ts
src/types.ts
src/view.ts
tests/features.test.ts
tests/routes.test.ts
tests/save.test.ts
tests/scenes.mjs
```

- `src/models.ts` 的 construct 增加幻影星环、晶翼与折射路线，巨像宽身、熔岩核心、双锤和震地蓄力圈。`src/opponents.ts` 的 telegraph、waveRange、waveWidth 和 `src/view.ts` 的 hazardModel 让震波亮带匹配实际判定。两招前摇分别为 1.15 秒和 1.05 秒。
- `src/challenges.ts` 的 rushLayout 预置隐藏治疗槽。`src/game.ts` 的 step 在前两波间各激活一个安全点，喘息时间 4.5 秒，保留原有自动修复。最近场边至少留出 3 米余地。`src/scenery.ts` 同步拾取物位置。
- `src/challenges.ts` 的 towerLayout 生成半径 19 米的整块圣殿。`src/levels.ts` 的 Floor.radius 和 contains、`src/game.ts` 的 move 做圆形边界与外向速度限制。`src/hud.ts` 的 map、`src/scenery.ts` 的 landscape 及 `src/atmosphere.ts` 的 atmosphere 分别负责圆形地图、石材台面和金环、灯柱、暖色商店和冷色祭坛、稀薄雾和缓慢光尘。
- `src/types.ts` 的 ArchiveId、SaveData，`src/save.ts` 的 loadSave，`src/progression.ts` 的 bestiary 与 scholar，`src/game.ts` 的 strike、loadTower、choose，`src/menus.ts` 的 archive 扩展六种敌人、已遇见和已获得的试炼祝福。保留旧存档与既有成就，收藏不把局内强化带入新局。
- `tests/features.test.ts` 检查实际杀敌、治疗、波次、圆形边界、祝福和新前摇。`tests/routes.test.ts` 按新地形实走休息层。`tests/save.test.ts` 检查收藏迁移与过滤。`tests/scenes.mjs` 对实际 Three.js 对象、预警、补给、圣殿、图鉴进行浏览器断言。

## 3. 已运行验证与真实结果

首轮 `npm run test` 65/65 通过。初次构建报 `src/scenery.ts(10,1): error TS6133: 'sanctuarySurface' is declared but its value is never read.`，已清理重复导入。
重新运行 `npm run test && npm run build && npm run test:browser` 的结果为 **全部通过**。完整临时日志位于 `/tmp/starqa/verified.log`。Vite 可能报告 Three.js 分包超 500 kB 的非阻断警告。
```text
      Tests  65 passed (65)
✓ built in 1.61s
Title, local font and deferred 3D verified 131 ms to DOMContentLoaded
balanced draws verified ibl, pbr, shadow
low draws verified pbr
Menus, movement, charge, pointer lock, pause, quality and daily verified
Checkpoint, portal, first clear reward and next region verified
Save reload, upgrade, level switch, boss and reset verified
high draws verified bloom, ibl, output, pbr, shadow
balanced draws verified ibl, pbr, shadow
Touch camera, multi-touch, cancellation, lock, heavy attack, pause, portal and responsive HUD verified
Backup, badges, relic slots, consumables, guards, healing compass, trial rooms, rush and veteran verified
3D states verified: altitude, alerts, status, wind, loot, distant scenery, gate trail, daily extraction and boss phases [
Unavailable storage and WebGL fallback verified
Chrome smoke PASS 158.0.8127.36 screenshots: qa-screenshots
git diff --check: 通过
```

## 4. 未完成事项与下一步第一条指令

1. 完整阅读本文件，执行 `git status -sb && git log -2 --oneline && cat package.json src/models.ts src/view.ts src/geometry.ts src/materials.ts`，再通读 `src/game.ts`、`src/opponents.ts`、`src/audio.ts`、`src/main.ts`、`tests/scenes.mjs` 与 `tests/browser.mjs`。新请求需使用 Three.js GLTFLoader 与 AnimationMixer，从 public/models/ 按需加载 .glb，启用阴影与 IBL envMapIntensity。动作名为 Idle、Run、Jump、Glide、Attack1、Attack2、Attack3、Heavy、Dash、Hit、Death。缺文件、404 或解码失败应无报错地保持程序化兜底。注意模型复用、场景切换和异步资源释放。
2. 升级程序化主角 warden 的人体装甲比例，连击光刃形态、滑翔展开多片半透明以太光翼。将三首领从 construct 完全分离为独立生成器，保留上一轮预警。ash 用悬浮熔岩核心、多段浮空黑曜石肩甲、双持火环巨剑。phantom 用半透明折射棱镜斗篷、四面环绕星象镜。colossus 用重型石像鬼轮廓、双臂链锤、背部发光符文柱。体积、动作与轮廓均需显著区分。
3. 基于剑尖和剑柄世界坐标的历史帧生成半透明动态拖尾网格，连击与重击改变颜色和宽度。主角与敌人受击需定向位移、姿态后仰、材质自发光闪烁，补足镜头演出。分层 Web Audio 合成轻击三段、重击破甲、完美闪避子弹时间、风柱升空、岩浆冒泡、首领吼叫，音高微随机。新增单元测试和 Chrome 场景断言，同时覆盖 GLB 成功、缺失和加载失败。执行 `npm run test && npm run build && npm run test:browser` 并核实完整退出状态。

## 5. 关键约束与已排雷结论

- 新会话按 AGENTS.md 先通读本文件和上述相关源码，保持已有改动。不要回退六维升级，不能把先前 35 或 62 项用例的通过当成本轮验收。
- 沿用 aetherfall-save-v1，保留旧主线检查点、原有已解锁成就和跨标签页写入保护。导入存档需要显式确认。幻影和巨像在战斗中仍是 boss，用 bossType 区分图鉴。
- 场景道具模型在建关时生成，动态治疗球需要复用预置槽并实时更新位置。塔内休息层只有一个圆形地板，不能再假定有 floors[1]。震波宽度与伤害共享 waveWidth。
- 浏览器脚本依赖最新 dist，生产包与独立 Vite 场景页都有验证。仓库的 qa-screenshots/、dist/ 被忽略，软件渲染耗时较长。未接入真机测试。
