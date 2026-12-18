# 武器元素状态 / Weapon Element Status

**用火和雷烧尽一切邪法！**

给《影之刃零》的 25 组剑形主武器和偃月刀加元素效果。五种元素各自开关，每把武器也有独立开关。

命中、累积、伤害、冰冻、感电、点燃和流血全部由游戏自己判定。脚本只在玩家身上挂游戏原有的效果，不改敌人属性，不按距离或动作推算命中。

前置：[Mods Menu - In-Game Mod Settings](https://www.nexusmods.com/phantombladezero/mods/149)（Nexus mod 149）。不需要 UE4SS。

## 安装

1. 退出游戏。
2. 打开游戏根目录（Steam 里右键游戏 → 管理 → 浏览本地文件），里面有 `Engine`、`ProjectPBZ`、`platform` 三个文件夹。
3. 把压缩包里的 `ProjectPBZ` 文件夹合并进这个根目录。
4. 启动游戏，设置 → Mods Menu → `武器元素状态`。

装好就生效，开关默认全开。改开关不用重启游戏；增删 mod 要重启。

## 用脚本装（可选）

```powershell
.\install.ps1 -GameRoot 'E:\SteamLibrary\steamapps\common\PBZ'
```

脚本复制 mod 文件夹，并在菜单的 `discovered.txt` 里补一条记录。不在默认路径的装法用 `-GameRoot` 指定。

## 支持的武器

25 组：木制黑伤、黑伤、残钢刃、黑伤双刃、长形黑伤、红妆鬼斩、痴者残剑、亡命斩马刀、白蟒赤练、天玄青铜剑、破军、灵蛇软剑、白山风雷剑、荡寇凶刃、炽刃、妖锯、断肢锯、偃月刀、刺骨混沌、白影、紫冥剑、乱莺剑、黑魔伤、绝影、痴者醉剑。

双持的两把武器分别挂外观；乱莺剑没铸魂时，天邈（副手那把）不挂粒子。偃月刀只挂前端刀刃。其余武器的冰和混沌火也按同样比例缩短。

不支持的武器：别离残钩、天煞双钺、玉双环、圣母邪扇、影之武装。没有开关，也不加元素和外观。

同名变体共用一个开关：乱莺剑和天邈·乱莺共用 `Weapon_LuanYing`，长形黑伤用 `Weapon_Long`，炽刃用 `Weapon_ChiRen`。

## 菜单里的开关

共 31 项：总开关、冰、雷、混沌火、普通火、流血，加 25 个武器开关（`Weapon_` 开头）。

| 开关 | 效果 |
|---|---|
| 元素状态总开关 | 控制下面的元素和外观。关掉后不移除游戏招式自带的效果。 |
| 冰 | 混沌的冰效果每刀额外增加 0.5 倍元素值的冰冻累积。满条后由游戏触发冰冻。 |
| 雷 | 梦华的雷效果每刀增加 0.5 倍元素值的雷伤和感电累积。满条后由游戏触发感电。攒满后给敌人加一层全身雷光环，只是外观。 |
| 混沌火 | 刺骨混沌的火效果每刀增加 0.1 倍元素值的混沌伤害。刀身附带混沌火外观。 |
| 普通火 | 炽刃保持原版火焰状态。其他武器附带静音火焰，尝试增加 0.3 倍元素值的火伤，不改物理倍率。 |
| 流血 | 每把启用的武器额外增加 0.5 倍元素值的流血累积。流血伤害由游戏判定。没有刀身外观。 |
| 武器开关 | 25 个，每把武器一个。关掉当前武器时，模组撤掉自己加的效果和外观。 |

霜冻用游戏自己的 `GE_Chaos_FrostBuff`。开启霜冻且有已启用的主武器时，mod 会临时加上游戏自己的 `CharacterState.AbilityState.ChaosBlade.Ice` 标签，这个效果才生效；此时游戏会把你当作混沌刃冰形态。mod 只在标签原本不存在时添加，也只删除自己加的那一次（只记一个布尔值，不记层数）。

雷还有一个作用：两把刀都装备时，缺雷的那把会从另一把借两条雷修正（各 0.5 倍元素值），效果是常驻，不用重新上 buff。

## 设置文件

`ProjectPBZ\Content\Paks\~mods\ChiRenElementStatus.txt`

```
ElementStatus=On
Frost=On
Electrified=On
Chaos=On
Fire=On
Bleed=On
Weapon_WoodenSword=On
Weapon_Tang=On
Weapon_IronBlade=On
Weapon_Double=On
Weapon_Long=On
Weapon_GuiTouBlade=On
Weapon_ChiZheCanJian=On
Weapon_ZhanMaBlade=On
Weapon_SnakeDual=On
Weapon_RenOuQingTongJian=On
Weapon_PoJun=On
Weapon_SlitheringSword=On
Weapon_BaiShanShuangJian=On
Weapon_HorizontalBlade=On
Weapon_ChiRen=On
Weapon_YuuBlade=On
Weapon_Jigsaw=On
Weapon_RenOuYanYueDao=On
Weapon_CiGuHunDun=On
Weapon_BaiYing=On
Weapon_ZiMingJian=On
Weapon_LuanYing=On
Weapon_HeiMoShang=On
Weapon_JueYing=On
Weapon_ChiZheZuiJian=On
```

改完约 2 秒生效。缺的键会补上默认值，不认识的键原样保留。旧版本里的 `HitCm`、`FrostPerHit`、`ElecPerHit`、`ChaosTickDamage`、`FireSound` 不再读取。卸载时这个文件可以删。

## 日志

`%LOCALAPPDATA%\ProjectPBZ\Saved\ChiRenElementStatus-log.txt`

日志每段最多 400 行，满了写进 `ChiRenElementStatus-log-1.txt` 到 `-32.txt` 轮换。`run` 是脚本加载时间，`CHECK` 是每 0.5 秒一次的状态，`ACC` 是敌人身上的累积读数。

出问题时先看 `DIAG` 行。

## 已知限制

- 只在 Steam 版《影之刃零》上测过。
- 新增的 25 组武器还没有全部进游戏验证。外观和效果以游戏里实际看到的结果为准。
- 关掉开关或换武器时，脚本只撤自己加的效果和标记。敌人身上已经触发的状态按游戏规则结束。
- 炽刃的火焰状态会让物理伤害乘 0.55。这是游戏原版设定，不是这个 mod 加的。
- 除炽刃外，火伤和点燃的实际伤害数字没有单独测过。看有没有点燃，要看敌人身上的状态，不要只看刀上的粒子。
- 流血的 0.5 倍只是起点。实际累积和流血伤害要到游戏里调。
- 不同武器的粒子可能互相遮挡，帧率也要自己确认。
- 跨地图后能不能恢复效果，还要在游戏里确认。
- 截图和动图里的人物是另一个换装 mod 的效果，不是这个 mod 自带的。

## 卸载

删掉 `ProjectPBZ\Content\JavaScript\PBZModsMenu\Mods\ChiRenElementStatus\` 整个文件夹，再删上面的设置文件。或者：

```powershell
.\uninstall.ps1 -GameRoot 'E:\SteamLibrary\steamapps\common\PBZ'
```

## 说明

用的是游戏自带的 GameplayEffect 资产，没有打包任何游戏文件，游戏更新后一般不用改。素材版权归游戏官方，仅供个人娱乐，不要商用。
