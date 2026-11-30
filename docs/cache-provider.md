# 快照数据提供接口

`require('@inteyvat-wiki/genshin-data-scripts')` 只加载接口，不启动提取、不回溯历史，也不创建缓存。`sourceRoot` 必须显式传入，或通过 `GENSHIN_DATA_SOURCE`、显式选择的旧配置提供；不再回退当前目录或包内 `config.json`。`npm start` 等旧入口只在显式配置后使用。

下面的 API 示例在异步函数中执行。

普通 `prepare` 仅复用普通提取计划的正文。通过 `enrich-map-*` 添加资源的快照保留自己的来源记录，但不能作为普通计划的正文缓存；否则缓存命中与强制重建可能产生不同内容。需要长期复用的资源应作为 `resourceCaches` 明确进入准备计划。

```js
const data = require('@inteyvat-wiki/genshin-data-scripts');
const snapshot = await data.prepare({
    sourceRoot: 'D:/genshin data',
    cacheRoot: 'D:/GenshinCache/data', // 可省略，默认用户缓存目录
    folders: ['characters', 'misc'],
    languages: ['CHS', 'EN'],
});
const character = snapshot.getRecord('English', 'characters', 10000046);
const dates = snapshot.getRecordVersions('characters', 'hutao');
for (const { key, data: record } of snapshot.entries('English', 'characters')) {
    // 逐条消费，不在接口内部保留所有记录正文。
}
```

原始 ID 存在多个变体时，按 ID 读取会报歧义；可用 `keys()` 返回的精确记录键区分。语言接受短代码或完整名称；读取接口使用完整语言名。图片、数值、曲线和条目版本为同一快照的辅助数据，不由下游直接拼路径读取。

原生快照提供 `folderDigest(language, folder)`：它只根据固定读取语义版本、语言/栏目、按码元顺序排列的完整记录键和正文哈希生成摘要，不读取正文。仅计划、历史、辅助数据或 manifest 中的 ID 元数据变化不会改变摘要，新增、删除、重命名及正文变化会改变；`interactions` 跨语言统一为 `Shared`，保留内部路径。下游可据此复用未变栏目的索引，但仍从当前固定快照查询正文及辅助数据。摘要不是完整性校验，不能替代 `verify()`；实际读取仍检查正文哈希。为兼容旧/自定义快照，类型上该方法可选，缺失时下游须退回整快照身份，不从任意自定义 manifest 猜测正文身份。

## 缓存结构与更新

- `objects/`：按内容 SHA-256 寻址的 JSON 记录，跨快照复用，不再向 genshin-db 写完整记录。
- `snapshots/`：不可变清单，包含计划、每个文件的内容身份、源记录 ID、增删改列表和父快照。
- `plans/`、`current.json`：已完成快照指针。发布前校验全部记录内容；失败不切换 current。
- `history/`：按历史输入、源身份和解析规则确定的可重建版本计算缓存，不含正文。
- `staging/`：子进程独立输出目录，完成或失败后仅清理本次创建的目录。
- `prepare.lock`：防止多个准备过程同时修改指针。进程意外终止可能留下锁；确认没有准备进程后才可人工移除，不自动抢占。

默认缓存位置为用户缓存目录下的 `Inteyvat-Wiki/genshin-data`；可用 `GENSHIN_DATA_CACHE` 或 `cacheRoot` 覆盖。不要放入包安装目录、提交 Git 或随 npm 发布。

第一阶段采用保守失效：所选范围内任意提取代码、源数据树、参与的 Lua 或资源映射输入变化就重新提取所选分类，不是逐表/逐条精确增量。当前要求原始 Git 仓库输入已提交；脏输入明确报错，不给未标记的源数据猜版本。原始目录只读。

每次 prepare 校验缓存内容，缺失/损坏时重建；`force: true` 显式重新提取。成功返回的句柄固定在一个 snapshotId，后续 current 切换不会改变旧句柄读到的内容。旧快照和未引用对象目前不自动回收，以免删除仍在使用的数据。

## 历史版本

默认回溯条目版本，需要非浅克隆的源 Git 仓库。`historyRefs` 中的引用在准备开始时解析为固定提交，按所列顺序拼接各自的 first-parent 序列，并对重叠提交去重。不会扫描无关分支及工具内部引用。已有 3.3 特判保留，可通过 `versionOverrides` 指定覆盖。

已核验的本地源仓库老历史在 master，新分支不包含完整老历史，因此仅选 HEAD 不完整。请按实际布局显式传入 `historyRefs: ["refs/remotes/origin/master", "HEAD"]`。兼容旧配置时，只有 sourceRoot 与显式配置中的 `GenshinData_folder` 匹配，才复用 `textmap_history_refs`（或 `textmap_history_ref`）和 `textmap_version_overrides`；显式 API 参数优先。

版本以 `recordVersions/<folder>.json` 存入快照，通过 `getRecordVersions(folder, key)` 读取。若只变更历史引用或版本覆盖，原有正文可复用。旧的 TextMap 频次缓存不迁移也不再读取。

历史计算独立缓存于 `<cacheRoot>/history/`，以有序的历史提交及版本、源条目身份集合、历史解析代码及占位边界规则共同确定缓存键。不依赖安装位置、译名、导出文件名或无关的字幕/展示提取代码；命中后重新映射到本轮导出键。新增/移除身份、历史或规则变化都会重算，缓存损坏会校验失败并重建。`force: true` 同时跳过历史缓存。不做跨不同历史序列的增量推断。

`introducedVersion` 是源表中最早确认该 ID 存在的版本，排除已经核实的提前占位；`updatedVersion` 是条目出现后可比较的简中或英文文本或文档最近一次变化的版本。无法确认的字段为 `null`。具体证据与限制见[条目版本](../versions/README.md)。

`versions: false` 明确跳过历史。版本开启/关闭是不同缓存计划。`historyId` 标识回溯所用的提交和版本序列。

## Lua 与资源解析输入

任务字幕使用 `luaRoot` 或 `GENSHIN_LUA_PATH`，也保留显式旧配置的 `Lua_folder`；否则查找 `<cacheRoot>/lua`。输入字节码内容哈希纳入计划。不会执行游戏 Lua，也不负责从资源包提取字节码。缺失目录或没有字节码会明确提示所需配置项和实际路径。

Lua 字节码读取、配置/共享配置关联、角色脚本分析或字幕调用分析失败时，会携带文件与阶段信息终止准备；重复且有歧义的任务配置也会阻止输出。不会跳过坏文件并缓存部分结果，失败后另一语言的查询仍会重试而不是把部分结果当成功。升级后应先核对错误指向的输入格式或解析规则，不能通过删除输入或忽略异常来凑齐一次“成功导出”。

千星奇域和头像框的外部资源映射可以通过以下配置传入：

```js
resourceCaches: {
    miliastra: 'D:/GenshinCache/assets/miliastra-resources.json',
    profileFrames: 'D:/GenshinCache/assets/profile-frame-resources.json',
    worldAreas: 'D:/GenshinCache/assets/world-areas/world-areas.json', // maps 必需
}
```

对应环境变量仍为 `MILIASTRA_RESOURCE_CACHE` 和 `PROFILE_FRAME_RESOURCE_CACHE`。默认在 `<cacheRoot>/resources/` 查找 `miliastra-resources.json`、`profile-frame-resources.json`；没有包内 `.cache` 回退，npm 包不携带资源输入。显式路径优先于环境变量。映射及其声明的来源文件都要通过哈希校验，旧映射不会因最终输出缓存命中而被默默接受。

地图一级、二级地区范围只使用客户端资源缓存：`resourceCaches.worldAreas` / `MAP_WORLD_AREA_RESOURCE_CACHE` / CLI `--world-area-resources`，未指定时查找 `<cacheRoot>/resources/world-areas.json`。`maps` 同时要求 `resourceCaches.mapAreaConfigs`（`MAP_AREA_CONFIG_RESOURCE_CACHE`），默认 `<cacheRoot>/resources/map-area-configs.json`。缺失、过期或客户端版本不受支持都会停止准备，不回退社区 `BinOutput/Scene/WorldArea`。其余地图资源缓存只有显式提供路径或对应环境变量时才启用，不自动扫描资源。显式打开已生成快照不需要原始客户端在线。

使用 `require('@inteyvat-wiki/genshin-data-scripts/resources').prepare(kind, plan)` 显式准备资源，并将返回的 `cachePath` 传入上述 `resourceCaches`。完整参数、输出与研究边界见 [资源 API](../resources/README.md)。资源工作目录可以独立于快照缓存；不需要向包目录复制文件。

## 当前边界

- 保留旧导出命令的双目录输出作为过渡；只有新 prepare 接口保证完整数据由上游缓存独占维护。
- 两个组织包版本均为 `0.1.0`，内部依赖使用精确 npm 版本，不使用相邻仓库或 `file:` 依赖。包仍为私有且发布禁用；本地验证不等于授权正式发布或完成许可核验。
- 当前版本算法用临时 Git 仓库测试源 ID、文本/文档更新、占位边界、分支拼接及缓存失效，不使用旧 SQLite 或 TextMap 计数种子。真实数据验证使用独立测试缓存，不覆盖正式输出。不要将仅从 6.7 起始的不完整历史当成完整历史。
- 版本历史依赖源仓库可观察的表结构与文本关联；无法解析的历史证据保留未知，不以近似文本版本填补。数值正确性、资源缺失和当前提取适配仍需各自验证，不能仅凭新旧输出一致认定无误。

## 命令行与目录摘要

```text
npm run cache:prepare -- --source "D:/genshin data" --cache D:/GenshinCache/data --folders characters,misc --languages CHS,EN
npm run cache:inspect -- --cache D:/GenshinCache/data
npm run cache:verify -- --cache D:/GenshinCache/data
```

prepare 还支持 `--history-refs refs/remotes/origin/master,HEAD`、`--lua PATH`、资源映射选项、`--force` 和明确测试用途的 `--no-versions`。`--folders all` 仅展开已实现提取器，不从 genshin-db 旧目录补数据。

inspect 只读清单；verify 会读取并校验正文，但两者均不提取、不改 current、不要求原始源目录在线。直接运行 `node cache/cli.js` 时，stdout 是有界 JSON 摘要，准备进度写到 stderr。通过 npm 调用时，npm 默认还会输出命令头，自动化可使用静默模式。

更新源仓库后可先运行 `node cache/cli.js check-source --source "D:/genshin data" --history-refs OLD_COMMIT,HEAD`。此检查直接只读 Git 对象，不切换工作区、不制作快照、不调用 AnimeStudio；仅重跑地图、尘歌壶、七圣召唤、千星奇域、杂项的已维护字段校准。每个引用独立推断键名，列出相对首个成功校准的键名变化，并收集各组失败；不会把新键当成旧键硬套。省略引用时检查 HEAD，最多 32 个引用。缺表、空表、缺失或歧义锚点均返回非零，不会把尚未引入某功能的旧版本当成已通过。

`check-source` 通过只说明这些已登记的字段锚点仍可解析，不代表完整历史导出、所有行的语义或客户端资源二进制均兼容。仍需准备匹配资源并执行完整导出/上传验证。报告明确区分这几项边界；资源缓存的来源哈希与格式校验不会因此放宽。

已核验边界：7.1 `c5ef717b774` 与 7.2 `d7f2135c7eb` 的 21 组校准通过；7.0 `26df1dfbdf05` 的点位容器/点位属性、任务执行对象、套装组件内部字段仍是完整混淆结构，当前四组校准会明确失败。不能仅改最外层字段就认为兼容，尤其不能让未解析的套装坐标默认变成零。此边界是源 JSON 的结构差异，与资源缓存是否已更新无关。

`snapshot.catalog()` 返回语言、分类和数量，下游无需解析清单中的存储路径。`keys()` 返回防御性副本，不会因为调用方修改列表而污染后续读取。
