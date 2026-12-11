# Dress · 随机衣橱

把 [Cute-Dress/Dress](https://github.com/Cute-Dress/Dress) 仓库里的 3,768 张照片做成的一个浏览界面：**每次刷新随机抽 10 张**，排成三列瀑布流。

## 特点

- **刷新即换片**：每次打开 / 刷新页面，从 3,768 张里随机抽 10 张，随机分布在 587 位作者之间，尽量避免同一批出现重复作者。
- **不用下载图片**：图片走 GitHub 反代与 jsDelivr 边缘缓存，页面启动时自动探测哪个节点能连通（`ghfast` → `gh-proxy` → `jsDelivr` → `Fastly` → `Gcore`），仓库本身只有 1 MB 左右。
- **三列瀑布流**：按真实图片比例排版，LPT + 实测高度微调列高，图片加载前用比例占位，不抖动。
- **灯箱浏览**：点击任意图片放大，支持 `←` `→` 切换、`Esc` 关闭、手机左右滑动；可一键「只看 TA 的 N 张」。
- **作者可直达**：图片下方与灯箱里的 `@作者名` 都是链接，点击直达其 GitHub 主页；少数用了下划线等 GitHub 不允许字符的目录名，会跳到 GitHub 用户搜索结果。
- **其它**：`R` 键换一批、自动轮换（16 秒）、作者筛选、已相遇计数。

## 在线地址

| 入口 | 地址 | 说明 |
|---|---|---|
| GitHub Pages | **https://2099742859-lgtm.github.io/dress-gallery/** | 每次 push 自动部署，国内直连较慢 |

> 此前挂在国内 CDN 上的镜像已下线（静态快照无法跟上游更新，且部分校园网访问受限），只保留 GitHub Pages 一个入口。

站点由 GitHub Pages 托管，每次 push 到 `main` 都会自动重新部署。

数据清单（约 230 KB）优先从 jsDelivr 读取同一仓库的 `data/images.js`，失败时依次回落到 fastly / gcore 节点，最后回落到同源文件 —— 因为 GitHub Pages 前面的加速网关对稍大的文件偶发 502。本地 `localhost` 与 `file://` 打开时直接读同目录文件，方便改完即生效。

## 本地预览

```bash
cd dress-gallery
python3 -m http.server 8000
# 打开 http://localhost:8000
```

直接双击 `index.html` 也能用（图片来自 CDN，需要联网）。

## 结构

```
dress-gallery/
├── index.html            # 页面结构
├── assets/
│   ├── style.css         # 排版与响应式
│   └── app.js            # 随机抽样、瀑布流、灯箱
├── data/
│   ├── images.js         # 图片清单（路径 / 尺寸 / 体积 / 主色），约 230 KB
│   ├── changelog.js      # 页面底部的更新公告
│   └── upstream.json     # 上次同步的上游提交
└── scripts/
    └── build_manifest.py # 重新扫描仓库生成清单
```

## 重新生成清单

仓库更新后（先 `git pull` 或重新 clone）：

```bash
python3 scripts/build_manifest.py --repo ../Dress --out data/images.js
```

脚本会读取每张图片的尺寸（含 EXIF 方向），跳过损坏文件和过小的图标。

## 定时同步上游

`.github/workflows/pages.yml` 里内置了一个定时任务：

| 项 | 值 |
|---|---|
| 触发时间 | 每周一、周四 09:00（北京时间，`cron: 0 1 * * 1,4`），平均 3.5 天一次 |
| 检查方式 | 调用 GitHub API 读取 `Cute-Dress/Dress` 的 HEAD 提交，与 `data/upstream.json` 记录比对 |
| 有新提交时 | 浅克隆上游 → 重新扫描生成 `data/images.js` → 记录新 HEAD → 提交并推送 → 自动重新部署 |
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

页面只铺最近 4 条，其余收在「查看全部 N 条更新」按钮里；展开后列表最高 400px、内部滚动，最多渲染 30 条 —— 同步次数再多也不会把页面拉长。

## 数据源变更记录

| 日期 | 变更 |
|---|---|
| 2026-12-05 | 上游由 fork `big5468/Dress` 切换回原仓库 `Cute-Dress/Dress`（3,726 → 3,768 张，补入 17 张） |

原仓库在 2026-12-03 之后仍有更新，fork 停在 11-28，所以改回原仓库作为同步源。

## 数据与版权

- 图片与项目内容来自 [Cute-Dress/Dress](https://github.com/Cute-Dress/Dress)，遵循 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)。
- 照片版权归各贡献者所有，本页面仅作非商业性的浏览展示，不复制、不改写原始文件。
