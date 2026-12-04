# 地区介绍背景图来源

这些文件来自《原神》客户端贴图。单张原图保留原始 Sprite 或 Texture2D 名称。

| 文件 | 来源 |
| --- | --- |
| `UI_Activity_Michiae_Bg.png` | [2.4 贴图，a6c2ee3](https://github.com/umaichanuwu/gi-2.4-tex-patch/tree/a6c2ee39c1b2694145a9af02b9b69b844276eb54/Texture2D/UI/Activity/Michiae/Bg) |
| `UI_Activity_Chasm_Bg.png` | 2.6 客户端 `04181462.blk`，`Activity_TheChasm` 背景 Sprite `-8273932862068094548` |
| `UI_Activity_Sumeru_Bg.png` | [3.0 贴图，f72cd86](https://github.com/TGSRedStone/GenshinTextures/tree/f72cd86d67aaafe76c3bd587cb939cb09c540000/Texture2D/UI/Activity/Sumeru/Bg) |
| `UI_Activity_Sumeru_CWSM_Bg.png` | [3.1 贴图，70b12a7](https://github.com/TGSRedStone/GenshinTextures/tree/70b12a7806214a2142a8a449e6c26c5f2aec16db/Texture2D/UI/Activity/Sumeru/CWSM/Bg) |
| `UI_Activity_Sumeru_QHSD_Bg.png` | [3.4 贴图，7349c30](https://github.com/umaichanuwu/Genshin3.4/tree/7349c30f91f736f8fe1abc125f07c5f8189650dd/Texture2D/UI/Activity/Sumeru/QHSD/Bg) |
| `UI_Activity_Sumeru_TMHY_Bg.png` | [3.6 贴图，81b8fc8](https://github.com/umaichanuwu/3.6-3.7textures/tree/81b8fc87a6308d65a356ecfb971cdae2aab67912/Texture2D/UI/Activity/Sumeru/TMHY/Bg) |
| `UI_Activity_Fontaine_Bg01.png` | 4.0 客户端 `Activity_Region_Fontaine` 的 `GrpImgBg01`，Sprite 来自 `00315107.blk` |
| `UI_Activity_Fontaine_Panorama.png` | 按 4.0 prefab 的 `RectTransform` 拼合 `Bg03 → Bg01 → Bg02`，保留原图透明外缘。三段以 1000 px 为高，左边缘依次位于 0、678、2726 px，输出为 4812 × 1000 px。原始 Sprite 来自 `00315107.blk` 和 `00589288.blk` |
| 4.1 及后续的背景图 | 7.2 Windows 客户端，沿每个活动 prefab 的 `GrpBg/ImgBg` 查找 `Image.sprite` 并导出 |

2.6 和 4.0 的块定位来自 [GIAssetLibIndexes](https://github.com/Escartem/GIAssetLibIndexes)，资源来自官方 Windows 散包。活动与图片路径的对应表见 [region-intro-images.js](../region-intro-images.js)。
