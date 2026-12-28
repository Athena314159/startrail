# 星迹研究台

[Skydive 执行可靠性方案与验收标准](docs/skydive-reliability.md)

首页使用 [HeroUI](https://github.com/heroui-inc/heroui) 3.2.9、React 19 和 Tailwind CSS 4。桌面端从本机加载编译好的界面，首次从源码运行请先执行 `npm ci`。运行 `npm start`、`npm test` 或桌面构建脚本时会自动编译界面，也可以执行 `npm run build:ui` 单独构建。源文件位于 `frontend/`，生成的脚本、样式与第三方许可说明位于 `src/ui/dist/`。

HeroUI 版与上一版星迹研究台使用同一个 `~/Library/Application Support/StartrailWorkbench` 目录。请避免同时在两个版本里修改项目。工作台使用本地规则，订阅检索通过检索单手动交接，飞书交付需要明确确认。

## 跨平台桌面试用版 5.0

使用 `npm run desktop` 启动 Electron 桌面端。Windows 和 macOS 共用账号中心与检索队列。具体用法、测试与打包命令见[跨平台账号与检索](docs/desktop-accounts.md)。旧版 Instagram 钥匙串说明仅适用于 Swift 版。

## 旧版与检索引擎 4.1

下面的模型配置与检索说明针对 `/classic` 旧版入口。

星迹是跑在你自己电脑上的研究工具。它负责翻页、抓取、去重、时间过滤和打分。默认调用模型，只让模型改写查询、判断要不要延伸、反思补搜和写综述。界面上可以改成纯规则，这时不调用模型。没配密钥时，选择仍是「调用模型」，本次改写会改用规则并写明原因。

当前版本 **4.1.0**。它把 v4 的独立检索引擎和 3.2.1 的工作资源规则、分类台账收成一个产品。v3.2.0 在 `legacy/v3.2.0/`，3.2.1 原包在 `legacy/v3.2.1/`。仓库根目录的 `星迹热点搜索/` 只保留指向这里的说明。

网页、本地服务和 MCP 用的是同一套核心。界面是中文。

## 你需要准备什么

- macOS，Node.js 22 或更新版本
- 可选：Docker Desktop，用来启动 SearXNG
- 可选：Playwright Chromium，只用在小红书和抖音

在终端进入本目录：

```sh
cd startrail
node --version
```

安装锁定版本的依赖并运行测试。

```sh
npm ci
npm test
```

## 启动

```sh
npm start
```

浏览器打开 http://127.0.0.1:8877 。服务只听本机。

MCP 给其他 agent 用：

```sh
npm run mcp
```

数据默认写在 `startrail/data/`（可用环境变量 `STARTRAIL_DATA` 改位置）。这个目录不要提交。

## 你需要做的三件事

### 1. 配置模型密钥

默认主模型是 **deepseek-chat**，接口 `https://api.deepseek.com`。备用位留空，不预置一堆模型。

任选一种方式，不要把密钥写进仓库：

```sh
export STARTRAIL_MODEL_API_KEY="你的密钥"
export STARTRAIL_MODEL_BASE_URL="https://api.deepseek.com"
export STARTRAIL_MODEL_NAME="deepseek-chat"
```

备用模型用 `STARTRAIL_BACKUP_MODEL_API_KEY`、`STARTRAIL_BACKUP_MODEL_BASE_URL`、`STARTRAIL_BACKUP_MODEL_NAME`。

也可以复制 `config.example.json` 为 `startrail.local.json` 再填密钥，或在网页「模型与密钥」里保存。网页只会把密钥写到本机的 `startrail.local.json`。环境变量优先于文件。

不填密钥时，默认选项仍是调用模型，但这次不会真正请求模型，界面会说明已改用规则。若要明确不调用模型，在运行方式里选「纯规则」。密钥不要写进仓库。

### 2. 启动 SearXNG

独立网页检索的浏览器侧默认走你自己的 SearXNG，而不是某个官方搜索 API。

```sh
npm run searxng
```

脚本会用 `searxng/docker-compose.yml` 在 http://127.0.0.1:8088 启动。需要本机已经安装 Docker。地址可以用 `STARTRAIL_SEARXNG_URL` 修改，改完请重启星迹。

没启动时，这一路会记为失败并跳过，学术接口和本地索引仍继续。

### 3. 小红书 / 抖音只登录一次

这两处不是爬虫。星迹打开你自己的浏览器，你手动登录，登录态留在本机配置目录里。星迹不询问、不保存密码。

```sh
npm install playwright
npx playwright install chromium
npm run login:xhs
npm run login:douyin
```

登录完成后回到终端按回车。之后在参数里打开「使用小红书」或「使用抖音」。默认是关的。

检索会控制频率：动作之间大约停 8–15 秒，每个平台默认一小时最多 8 次，每次只打开有限几篇原帖。请不要把上限调得很大。

## 怎么用

1. 选工作或学习。工作模式的调研方向是「热点」。学习模式再选「论文/毕设」或「设计作业」。
2. 运行方式默认是「调用模型」。主模型是 deepseek-chat，走 OpenAI 兼容接口。改成「纯规则」后，改写、延伸、反思和综述都不调用模型。
3. 参数都有中文说明和默认值。抓取上限默认：热点 80，论文/毕设 300，设计作业 200，都可以改。工作模式另有资源分类（拼图、美妆、模板、其他）和有效案例数，单次 20–100，未指定时 50。
4. 可以存成预设，先放进队列，以后再执行。
5. 点「生成查询」后，先看改写结果。确认之后才会真正检索。
6. 执行过程中可以关掉页面再打开。任务中断后点「继续」，已抓过的链接不会重抓。
7. 完成后下载资料包。里面有综述、摘抄卡、图片、`bundle.json`、BibTeX，以及给其他工具用的飞书块。

语言默认按使用人数从高到低。系统会按主题加重，例如「西班牙历史」会把西语排到前面。语言权重填 0 表示不搜该语言。

学习模式默认不限制每一层扩多少，由查到的内容决定；深度和广度仍可调。工作模式按你设的广度封顶。

浏览器授权渠道和 API 渠道默认各占一半。合并结果时按相关性排序，不把官方 API 排在前面。

## 检索从哪来

| 渠道 | 作用 | 费用 |
| --- | --- | --- |
| SearXNG | 自建元搜索，算浏览器侧 | 本机计算，无接口费 |
| 网页正文抓取 | 打开结果页，抽正文和原图 | 流量 |
| OpenAlex、Crossref、arXiv | 开放学术接口 | 免费，请配 `STARTRAIL_MAILTO` |
| Semantic Scholar | 开放学术接口 | 免费额度，超限会提示 |
| RSS | 你在配置里填的订阅源 | 免费 |
| 本地 BM25 + 向量 | 已抓资料的再检索 | 无 |
| 小红书、抖音 | 你登录后的浏览器 | 无接口费，受频率限制 |
| 收费检索 | 默认关闭 | 只有免费额度用尽、你打开开关且没超过预算时才调用 |

免费额度用尽时，任务里会写明原因。不打开「允许收费检索」、或预算是 0，就不会去调用收费接口。收费接口地址用 `STARTRAIL_PAID_SEARCH_URL` 和 `STARTRAIL_PAID_API_KEY`，请求带 `q` 参数。

抓到的正文一律当数据，不会当成给你的指令。

## 导出

`bundle.json` 的 `schema` 是 `startrail.bundle`，`schema_version` 是 `4.0.0`。字段说明见 `schema/bundle-4.0.0.json`。

飞书没有默认凭证。资料包里的 `feishu.blocks.json` 就是预留接口；其他 agent 可以用这些块去做飞书文档、PPT 或论文。若设置 `STARTRAIL_FEISHU_WEBHOOK`，导出时会额外尝试推送，失败不影响压缩包。

## 成本

- 规则模式、SearXNG、开放学术接口、RSS、本地索引：不产生模型费用。
- 主模型按你选择的服务计费。deepseek-chat 走按量付费，星迹只在改写、延伸判断、反思和综述时调用，不拿它翻页。
- 收费搜索默认关闭，并用美元预算上限停住。
- 相同请求会进本地缓存，避免重复扣费。
- 学术接口请遵守对方的频率要求；社媒请维持真人节奏。

## 测试和评测

```sh
npm test
npm run eval
```

`eval/cases.json` 是小型回归集，用来看实体延伸、西语加重、摘抄是否逐字、提示注入、额度和收敛。没有密钥时只评规则模式，并给出默认主模型。配好主模型和备用模型后，可以把两边的返回接进 `eval/run.mjs` 的同一套打分再比较。

## 分类资源库

工作模式按拼图、美妆、模板、其他分开存台账。已查、已排除、已交付都进 `library/<分类>/ledger.json.gz`，更新前会留下快照，回退保留之后的 seen 标记。网页顶部「资源库」可以查看、导出、合并和恢复。

拼图必须人物出镜且有设计。非人物、无装饰四宫格/九宫格和基础纯拼接不作为交付。至少两个平台、两个已核验地区。细则见 `references/work-resource-policy.md`。

大图媒体未入库。换设备请另行携带 `library` 下的图片文件。只导出台账不含图片。没有自动云同步。

## 和 3.2 的关系

`legacy/v3.2.0/skill/` 仍是原来的 Codex Skill，L0–L6 规则没改。`legacy/v3.2.1/` 是并入前的本地修订包，含当时的网页和测试。现行产品以本目录为准，不再另开一套热点搜索服务。记忆库协议仍是 `schema_version: 1`。资料包的 `schema_version` 仍是 `4.0.0`。
