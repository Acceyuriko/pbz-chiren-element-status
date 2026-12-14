# 炽刃元素状态 / ChiRen Element Status

**用火和雷烧尽一切邪法！**

给《影之刃零》的炽刃和白影两把刀加元素效果。四种元素各自开关。

命中、累积、伤害、冰冻、感电和点燃全部由游戏自己判定。脚本只在玩家身上挂游戏原有的效果，不改敌人属性，不按距离或动作推算命中。

前置：[Mods Menu - In-Game Mod Settings](https://www.nexusmods.com/phantombladezero/mods/149)（Nexus mod 149）。不需要 UE4SS。

## 安装

1. 退出游戏。
2. 打开游戏根目录（Steam 里右键游戏 → 管理 → 浏览本地文件），里面有 `Engine`、`ProjectPBZ`、`platform` 三个文件夹。
3. 把压缩包里的 `ProjectPBZ` 文件夹合并进这个根目录。
4. 启动游戏，设置 → Mods Menu → `炽刃元素状态`。

装好就生效，五个开关默认全开。改开关不用重启游戏；增删 mod 要重启。

## 用脚本装（可选）

```powershell
.\install.ps1 -GameRoot 'E:\SteamLibrary\steamapps\common\PBZ'
```

脚本复制 mod 文件夹，并在菜单的 `discovered.txt` 里补一条记录。不在默认路径的装法用 `-GameRoot` 指定。

## 菜单里的五个开关

| 开关 | 效果 |
|---|---|
| 元素状态总开关 | 控制下面四项。关掉后不移除游戏招式自带的效果。 |
| 冰 | 白影的冰效果每刀额外增加 0.7 倍元素值的冰冻累积。满条后由游戏触发冰冻。 |
| 雷 | 梦华的雷效果每刀增加 0.5 倍元素值的雷伤和感电累积。满条后由游戏触发感电。攒满后给敌人加一层全身雷光环，只是外观。 |
| 混沌火 | 刺骨混沌的火效果每刀增加 0.1 倍元素值的混沌伤害。刀身附带混沌火外观。 |
| 普通火 | 炽刃保持原版火焰状态。白影附带静音火焰，尝试增加 0.3 倍元素值的火伤。 |

雷还有一个作用：两把刀都装备时，缺雷的那把会从另一把借两条雷修正（各 0.5 倍元素值），效果是常驻，不用重新上 buff。

## 设置文件

`ProjectPBZ\Content\Paks\~mods\ChiRenElementStatus.txt`

```
ElementStatus=On
Frost=On
Electrified=On
Chaos=On
Fire=On
```

改完约 2 秒生效。缺的键会补上默认值，不认识的键原样保留。卸载时这个文件可以删。

## 日志

`%LOCALAPPDATA%\ProjectPBZ\Saved\ChiRenElementStatus-log.txt`

日志每段最多 400 行，满了写进 `ChiRenElementStatus-log-1.txt` 到 `-32.txt` 轮换。`run` 是脚本加载时间，`CHECK` 是每 0.5 秒一次的状态，`ACC` 是敌人身上的累积读数。

出问题时先看 `DIAG` 行。

## 已知限制

- 只在 Steam 版《影之刃零》上测过。
- 关掉开关或换武器时，脚本只撤自己加的效果和标记。敌人身上已经触发的状态按游戏规则结束。
- 炽刃的火焰状态会让物理伤害乘 0.55。这是游戏原版设定，不是这个 mod 加的。
- 白影或炽刃上火伤后的实际伤害数字没有单独测过。看有没有点燃，要看敌人身上的状态，不要只看刀上的粒子。
- 截图和动图里的人物是另一个换装 mod 的效果，不是这个 mod 自带的。

## 卸载

删掉 `ProjectPBZ\Content\JavaScript\PBZModsMenu\Mods\ChiRenElementStatus\` 整个文件夹，再删上面的设置文件。或者：

```powershell
.\uninstall.ps1 -GameRoot 'E:\SteamLibrary\steamapps\common\PBZ'
```

## 说明

用的是游戏自带的 GameplayEffect 资产，没有打包任何游戏文件，游戏更新后一般不用改。素材版权归游戏官方，仅供个人娱乐，不要商用。
