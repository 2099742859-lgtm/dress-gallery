# Dress · 随机衣橱

把 [Cute-Dress/Dress](https://github.com/Cute-Dress/Dress) 仓库里的 3,768 张照片做成的一个浏览界面：
**随机抽一批**，也可以 **按分区逛、按作者找、按单张分享**。

## 特点

- **随机抽样**：每次刷新从 3,768 张里随机取 10 张，按作者加权（权重 `sqrt(张数)`），一批内尽量不重复作者。
- **真的能逛**：27 个字母分区、587 位作者索引、作者名与路径搜索、本地收藏、「上一批」回退、跨会话「已相遇」计数。
- **单张可分享**：`#/p/<路径>` 是独立链接，打开即定位到那张图，并铺开该作者的全部照片作为语境；浏览器后退即关灯箱。
- **图片不落地**：原图节点启动时并发探活（raw → jsDelivr → Fastly → Gcore），缩略图经 `wsrv.nl` 转 WebP 四档 `srcset`，仓库只有 1 MB 出头。
- **移动端可用**：单列满宽、按钮重排、字号不小于 11px、对比度 ≥ 4.5:1；灯箱有焦点陷阱与焦点回位。
- **无构建、无框架**：原生 HTML/CSS/JS，只有一个页面。

## 路由

```
#/                    随机抽样 10 张（默认）
#/browse              27 个字母分区的索引
#/browse/A            分区 A 的全部照片
#/authors             587 位贡献者，按张数排序，可筛选
#/a/<作者名>           某位作者的全部照片
#/saved               本地收藏（localStorage）
#/p/<编码后的路径>      单张照片 + 灯箱，可直接分享
```

快捷键：`R` 换一批（仅随机页）、`←` `→` 切换、`Esc` 关闭、`S` 收藏、`/` 搜索。

## 在线地址

GitHub Pages：**https://2099742859-lgtm.github.io/dress-gallery/** —— 每次 push 到 `main` 自动重新部署。

## 结构

```
dress-gallery/
├── index.html             页面骨架（视图由 JS 渲染）
├── assets/
│   ├── style.css          排版、响应式、灯箱
│   └── app.js             路由、抽样、分区/作者/搜索/收藏、灯箱
├── data/
│   ├── images.js          图片清单（脚本版，兼容旧用法）约 230 KB
│   ├── images.json        同一份清单的 JSON 版（前端优先用它）约 230 KB
│   ├── changelog.js       更新公告（脚本版）
│   ├── changelog.json     同一份公告的 JSON 版
│   └── upstream.json      上次同步的上游提交
└── scripts/
    ├── build_manifest.py   重新扫描仓库生成清单
    ├── append_changelog.py 追加更新公告
    ├── record_upstream.py  记录上游 HEAD
    └── count_images.py     统计张数
```

前端对清单是**双轨**的：先 `fetch data/images.json`，失败再动态加载 `data/images.js` 读 `window.DRESS_DATA`。
两份由 `build_manifest.py` 一次写出，内容完全一致，不需要手工同步。

## 本地预览

```bash
cd dress-gallery
python3 -m http.server 8000
# 打开 http://localhost:8000
```

清单走 `fetch`，所以要用 http 打开；直接双击 `index.html` 时取不到 JSON，页面会自动回落到 `images.js` 脚本版，仍然能看。

## 重新生成清单

```bash
python3 scripts/build_manifest.py --repo ../Dress --out data/images.js
# 同目录会同时写出 data/images.json
```

脚本读取每张图的尺寸（含 EXIF 方向）、体积与主色，跳过损坏文件和过小的图标。

## 定时同步上游

`.github/workflows/pages.yml` 里内置了一个定时任务：

| 项 | 值 |
|---|---|
| 触发时间 | 每周一、周四 09:00（北京时间，`cron: 0 1 * * 1,4`），平均 3.5 天一次 |
| 检查方式 | 调用 GitHub API 读取 `Cute-Dress/Dress` 的 HEAD 提交，与 `data/upstream.json` 记录比对 |
| 有新提交时 | 浅克隆上游 → 重新扫描生成 `images.js` + `images.json` → 记录新 HEAD → 提交并推送 → 自动重新部署 |
| 没有新提交 | 直接跳过，不下载 1.6 GB 仓库 |
| 合并之后 | 在页面底部追加一条更新公告，并重新部署 |

也可以在 Actions 页面手动点 **Run workflow** 强制检查一次。

## 更新公告

页面底部有一个「更新公告 / Sync Log」区块，数据在 `data/changelog.js`。

同步任务在合并完成后会自动追加一条记录，内容包括：日期、上游新提交数、新增照片数、当前总数，以及「上游对比」和「运行记录」两个链接。

```bash
# 手动补一条（一般不需要，Actions 会自动写）
python3 scripts/append_changelog.py --file data/changelog.js \
  --date 2026-12-08 --commits 3 --added 12 --total 3738 \
  --compare https://github.com/Cute-Dress/Dress/compare/aaa...bbb \
  --run https://github.com/2099742859-lgtm/dress-gallery/actions/runs/123
```

同一天多次同步会合并成一条，最多保留 40 条。

页面默认只铺最近 3 条，三条以内不出现「查看全部」；更多记录收在「查看全部 N 条更新」里，展开后列表限高 380px、内部滚动，同步次数再多也不会把页面拉长。

## 数据源变更记录

| 日期 | 变更 |
|---|---|
| 2026-12-05 | 上游由 fork `big5468/Dress` 切换回原仓库 `Cute-Dress/Dress`（3,726 → 3,768 张，补入 17 张） |
| 2026-12-12 | 前端重构：分区 / 作者 / 搜索 / 收藏 / 单图链接；缩略图转 WebP；清单同时产出 JSON |

原仓库在 2026-12-03 之后仍有更新，fork 停在 11-28，所以改回原仓库作为同步源。

## 数据与版权

- 图片与项目内容来自 [Cute-Dress/Dress](https://github.com/Cute-Dress/Dress)，遵循 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)。
- 照片版权归各自贡献者所有，本页面仅作非商业性的浏览展示，不复制、不改写原始文件。
