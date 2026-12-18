"use strict";
// Main weapons. Only player-side buffs change combat. Enemy state is sampled for diagnostics.
const UE = require("ue"), puerts = require("puerts");
const KSL = UE.KismetSystemLibrary;
const gameInstance = puerts.argv && puerts.argv.getByName ? puerts.argv.getByName("GameInstance") : undefined;

const FILE = "ChiRenElementStatus.txt"; // in ProjectPBZ/Content/Paks/~mods
const LOG_FILE = "ChiRenElementStatus-log.txt"; // in ProjectPBZ/Saved
const READ_MS = 2000, TICK_MS = 500, LOG_MAX = 400, LOG_SLOTS = 32;
const CHIREN = "Weapon.Type.LongBlade.ChiRen";
const BAIYING = "Weapon.Type.BaiYing";
const CHAOS_FIRE_TAG = "CharacterState.AbilityState.ChaosBlade.Fire";
const CHAOS_ICE_TAG = "CharacterState.AbilityState.ChaosBlade.Ice";
const LUANYING_SNAP_TAG = "CharacterState.AbilityState.LuanYing.SnapSoul";
const TIANMIAO_TAG = "CharacterState.AbilityState.LuanYing.TianMiaoShown";
const FROST_ATTR = "Frost_Accumulation", ELEC_ATTR = "Electrified_Accumulation";
const SHOCK_TAG = "CharacterState.StatusInfliction.Electrified";
const FROZEN_TAG = "CharacterState.StatusInfliction.Frost.Effect";
const FROST_MOB = "/PBZCombatAsset/Prototypes/GameplayEffects/Inflictions/GE_Frost_Mob.GE_Frost_Mob_C";
const FROST_RESIST = "/PBZCombatAsset/Prototypes/GameplayEffects/Inflictions/GE_Frost_Resistance_Mob.GE_Frost_Resistance_Mob_C";
const IGNITE_GE = "/PBZCombatAsset/Prototypes/GameplayEffects/Inflictions/GE_Ignite.GE_Ignite_C";
const IGNITE_DOT = "/PBZCombatAsset/Prototypes/GameplayEffects/Inflictions/GE_Ignite_Dot.GE_Ignite_Dot_C";
const CHAOS_GE = "/PBZCombatAsset/Prototypes/GameplayEffects/Inflictions/GE_Chaos.GE_Chaos_C";
const ELEC_MOB = "/PBZCombatAsset/Prototypes/GameplayEffects/Inflictions/GE_Electrified_Mob.GE_Electrified_Mob_C";
// Infinite and without a gameplay cue: BaiYing's ice buff lasts 5 s and replays its ice cue on every re-apply.
const ICE_FX = "/PBZCombatAsset/ActorData/Players/Hun/Weapon/ChaosBlade/GE_Chaos_FrostBuff.GE_Chaos_FrostBuff_C";
const THUNDER_FX = "/PBZCombatAsset/ActorData/Mobs/078_MengHua/GameplayEffects/GE_MengHua_WeaponBuff_Lightning.GE_MengHua_WeaponBuff_Lightning_C";
const CHAOS_FX = "/PBZCombatAsset/ActorData/Players/Hun/Weapon/ChaosBlade/GE_Chaos_FireBuff.GE_Chaos_FireBuff_C";
const CHIREN_FIRE = "/PBZCombatAsset/ActorData/Players/Hun/Abilities/ChiRen/GE_ChiRen_FireState.GE_ChiRen_FireState_C";
// the duration the game fills in itself is 15 s; this one is about 115 days, so the fire lasts while the blade is in hand
const SBC_FIRE = "SetByCaller.MainWeapon.ChiRen.FireStateDuration", LONG_SECONDS = 1e7;

// Stable setting IDs group variants that share a main weapon name.
const mainWeapons = [
    ["WoodenSword", "木制黑伤", "木製黑傷", "WOODEN SANGUINE", "WoodenSword", "WoodenSword,Young_WoodenSword"],
    ["Tang", "黑伤", "黑傷", "SANGUINE", "TangBlade.Default", "TangBlade,TangBlade_HorseCartCombat"],
    ["IronBlade", "残钢刃", "殘鋼刃", "JAGGED STEEL", "Iron", "IronBlade"],
    ["Double", "黑伤双刃", "黑傷雙刃", "SANGUINE TWIN", "DoubleBlade.Default", "DoubleBlade_R,DoubleBlade_L"],
    ["Long", "长形黑伤", "長形黑傷", "SANGUINE REACH", "LongBlade.Default", "Long"],
    ["GuiTouBlade", "红妆鬼斩", "紅妝鬼斬", "SCARLET WRAITHBLADE", "GuiTouBlade", "GuiTouBlade"],
    ["ChiZheCanJian", "痴者残剑", "痴者殘劍", "THE FANATIC'S BROKEN BLADE", "ChiZheCanJian", "ChiZheCanJian"],
    ["ZhanMaBlade", "亡命斩马刀", "亡命斬馬刀", "OUTLAW WARBLADE", "ZhanMaBlade", "ZhanMaBlade"],
    ["SnakeDual", "白蟒赤练", "白蟒赤練", "WHITE SERPENT & CRIMSON VIPER", "SnakeDual.CurrentHanded", "SnakeDual_Long,SnakeDual_Short"],
    ["RenOuQingTongJian", "天玄青铜剑", "天玄青銅劍", "TIANXUAN BRONZE SWORD", "BronzeSword", "BP_Weapon_BronzeSword_C"],
    ["PoJun", "破军", "破軍", "ARMYBREAKER", "PoJun", "PoJun"],
    ["SlitheringSword", "灵蛇软剑", "靈蛇軟劍", "SOFT SNAKE SWORD", "SlitheringSword", "SlitheringSword"],
    ["BaiShanShuangJian", "白山风雷剑", "白山風雷劍", "BAISHAN STORMSWORDS", "BaiShanFengLeiJian", "BP_WeaponActor_FengLeiJian_R_Wind_C,BP_WeaponActor_FengLeiJian_L_Thunder_C"],
    ["HorizontalBlade", "荡寇凶刃", "蕩寇凶刃", "JUGGERNAUT", "Horizontal", "Horizontal"],
    ["ChiRen", "炽刃", "熾刃", "BLAZING EDGE", "LongBlade.ChiRen", "ChiRen"],
    ["YuuBlade", "妖锯", "妖鋸", "FIEND SAWS", "DoubleBlade.YuuBlade", "YuuBlade_R,YuuBlade_L"],
    ["Jigsaw", "断肢锯", "斷肢鋸", "BONESAW", "Jigsaw", "Jigsaw"],
    ["RenOuYanYueDao", "偃月刀", "偃月刀", "CRESCENT BLADE", "YanYueDao", "YanYueDao"],
    ["CiGuHunDun", "刺骨混沌", "刺骨混沌", "FREEZING CHAOS", "ChaosBlade", "ChaosBlade"],
    ["BaiYing", "白影", "白影", "WHITESHADOW", "BaiYing", "BaiYing"],
    ["ZiMingJian", "紫冥剑", "紫冥劍", "AUREATE", "TangBlade.Default", "ZiMingJian"],
    ["LuanYing", "乱莺剑", "亂鶯劍", "WILD ORIOLE SWORD", "LuanYing", "LuanYing,TianMiao"],
    ["HeiMoShang", "黑魔伤", "黑魔傷", "INFERNAL ROUGE", "HeiMoShang", "HeiMoShang,HeiMoShang_Prologue"],
    ["JueYing", "绝影", "絕影", "SHADOWLESS EDGE", "DoubleBlade.JueYing", "JueYing_R,JueYing_L"],
    ["ChiZheZuiJian", "痴者醉剑", "痴者醉劍", "THE FANATIC'S DRUNKEN SWORD", "ChiZheCanJian", "ChiZheZuiJian"]
].map(([id, hans, hant, en, type, classes]) => ({
    id, key: "Weapon_" + id, label: { en, "zh-Hans": hans, "zh-Hant": hant },
    tag: "Weapon.Type." + type,
    classes: classes.split(",").map(c => c.startsWith("BP_") ? c : "BP_Weapon_Hun_" + c + "_C"),
    dual: ["LuanYing", "BaiShanShuangJian", "Double", "YuuBlade", "JueYing", "SnakeDual"].includes(id),
    // the wild oriole is one sword until its soul is forged into the TianMiao pair
    either: id === "LuanYing"
}));

const N = { ElementStatus: "On", Frost: "On", Electrified: "On", Chaos: "On", Fire: "On", Bleed: "On" };
for (const weapon of mainWeapons)
    N[weapon.key] = "On";
const DEFAULT_TEXT = [
    "; The game handles hits, buildup and damage.",
    "; Fire keeps ChiRen lit and adds 0.3 x element as fire damage to other enabled weapons.",
    ...Object.keys(N).map(k => k + "=" + N[k]), ""].join("\r\n");

// a second load of this module replaces the first copy's timer instead of running beside it
const state = globalThis.__chiRenElementStatus = globalThis.__chiRenElementStatus || {};
if (state.timer)
    clearInterval(state.timer);
const previousThunder = state.closeThunder && state.closeThunder("reload");
const previousFire = state.closeWeaponFire && state.closeWeaponFire("reload");
const previousBleed = state.closeWeaponBleed && state.closeWeaponBleed("reload");
state.timer = undefined;
state.blind = state.blind || {}; // keys whose copy went on but whose handle cannot be followed: never applied twice
state.kept = state.kept || {}; // keys whose copy landed with a handle that reads idle: a remove is sent, but whether it came off cannot be read
state.particles = state.particles || {};

let on = false, fire = true, frost = true, elec = true, chaos = true, bleed = true;
let applied = false, readAt = -Infinity, made = false;
const logLines = [], run = Date.now();
let logPath, writeFailure, segment = 1, dropped = 0;
const failures = {};
let settingsResult, ticks = 0, lastCheck, lastCheckAt;
const classCache = {}, tagCache = {}, attrCache = {}, missing = {};

// Local JS object identities only. Do not keep old characters alive after travel.
function makeObjectId() {
    const ids = new WeakMap();
    let next = 1;
    return obj => {
        if (!ids.has(obj))
            ids.set(obj, next++);
        return ids.get(obj);
    };
}
const objectId = makeObjectId(), weaponId = makeObjectId();

function saveSegment(path, lines) {
    const header = "[run=" + run + " segment=" + segment + "] ";
    if (UE.EasyCsv.SaveStringToFileWithFullPath(header + lines.join("\r\n") + "\r\n", path) === false)
        throw new Error("save returned false");
}

function log(text) {
    const line = "[ChiRenElementStatus] " + text.replace(/\r?\n/g, "\\n");
    try { console.log(line); } catch (e) { }
    logLines.push(line);
    // Keep the completed segment intact while its archive is unavailable.
    if (logLines.length > LOG_MAX * 2) {
        logLines.splice(LOG_MAX, 1);
        dropped++;
    }
    const recovery = writeFailure && "[ChiRenElementStatus] LOG recovered after " + writeFailure + " dropped=" + dropped;
    try {
        if (logPath === undefined)
            logPath = KSL.ConvertToAbsolutePath(KSL.GetProjectSavedDirectory() + LOG_FILE);
        while (logLines.length + (recovery ? 1 : 0) > LOG_MAX) {
            const slot = (segment - 1) % LOG_SLOTS + 1;
            saveSegment(logPath.replace(/\.txt$/, "-" + slot + ".txt"), logLines.slice(0, LOG_MAX));
            logLines.splice(0, LOG_MAX);
            segment++;
        }
        saveSegment(logPath, recovery ? logLines.concat(recovery) : logLines);
    } catch (e) {
        if (!writeFailure) {
            writeFailure = "write failed at " + Date.now() + " " + String(e).replace(/\r?\n/g, "\\n");
            try { console.log("[ChiRenElementStatus] LOG " + writeFailure); } catch (_) { }
        }
        return;
    }
    if (recovery) {
        logLines.push(recovery);
        writeFailure = undefined;
        dropped = 0;
        try { console.log(recovery); } catch (_) { }
    }
}

function diagnose(key, error) {
    if (failures[key] !== error) {
        failures[key] = error;
        log("DIAG " + key + (error === undefined ? " recovered" : " failed " + error) + " time=" + Date.now());
    }
}

// A class that did not load is not remembered as missing: the next round asks again, so a slow start heals itself.
// The line is still said once, so a wrong path is not repeated 100 times a minute.
function cls(path) {
    if (classCache[path])
        return classCache[path];
    const c = UE.Class.Load(path);
    if (c) {
        classCache[path] = c;
        return c;
    }
    if (!missing[path]) {
        missing[path] = true;
        log("GE not found: " + path.split("/").pop());
    }
    return undefined;
}

function tag(name) {
    if (!tagCache[name]) {
        tagCache[name] = new UE.GameplayTag();
        tagCache[name].TagName = name;
    }
    return tagCache[name];
}

// one attribute of one character, read only: the mod never writes a bar, it only says what the bar is
function attrOf(actor, name) {
    try {
        const attr = attrCache[name] || (attrCache[name] = UE.PBZBlueprintFunctionLibrary.MakeAttribute(name, UE.BasicAttributeSet.StaticClass()));
        if (!attr)
            return undefined;
        const v = UE.PBZBlueprintFunctionLibrary.GetAttributeFromCharacter(actor, attr);
        return typeof v == "number" ? v : undefined;
    }
    catch (e) { return undefined; }
}

// one line of Paks/~mods/ChiRenElementStatus.txt: the key in any case, first line wins, ; or # starts a comment
function lineOf(text, key) {
    const m = new RegExp("^[ \\t]*" + key + "[ \\t]*=[ \\t]*([^;#\\r\\n]*?)[ \\t]*(?:[;#][^\\r\\n]*)?$", "im").exec(text);
    return m ? m[1] : undefined;
}

function onOff(text, key, fallback) {
    const s = lineOf(text, key);
    return s === undefined ? fallback : /^(on|1|true|yes)$/i.test(s);
}

// A file from an older build may miss a key. The missing lines are added at the end and nothing else is touched, so the
// comments and any hand-made keys stay where they are. A file that already has every key is never written.
function readSettings() {
    if (Math.abs(Date.now() - readAt) < READ_MS)
        return;
    readAt = Date.now();
    let text;
    try {
        const dir = KSL.GetProjectContentDirectory();
        const path = KSL.ConvertToAbsolutePath(dir + (/[\\/]$/.test(dir) ? "" : "/") + "Paks/~mods/" + FILE);
        text = DEFAULT_TEXT;
        if (UE.BlueprintPathsLibrary.FileExists(path)) {
            const out = puerts.$ref("");
            if (!UE.EasyCsv.LoadStringFromLocalFile(path, out)) {
                settingsResult = "failed";
                diagnose("settings", "load returned false");
                return; // locked mid-save: keep the values we have
            }
            const old = String(puerts.$unref(out)).replace(/^\uFEFF/, "");
            settingsResult = "ok";
            const miss = [];
            for (const k in N)
                if (lineOf(old, k) === undefined)
                    miss.push(k + "=" + N[k]);
            if (miss.length) {
                text = old + (/\r?\n$/.test(old) ? "" : "\r\n") + miss.join("\r\n");
                UE.EasyCsv.SaveStringToFileWithFullPath(text, path);
                log("settings file: added " + miss.join(", "));
            }
            else
                text = old;
        }
        else {
            settingsResult = "defaults";
            if (!made) {
                made = true;
                UE.EasyCsv.SaveStringToFileWithFullPath(text, path);
                log("settings file created: " + FILE);
            }
        }
        on = onOff(text, "ElementStatus", false);
        fire = onOff(text, "Fire", true);
        frost = onOff(text, "Frost", true);
        elec = onOff(text, "Electrified", true);
        chaos = onOff(text, "Chaos", true);
        bleed = onOff(text, "Bleed", true);
        for (const weapon of mainWeapons)
            weapon.enabled = onOff(text, weapon.key, true);
        diagnose("settings");
    }
    catch (e) {
        settingsResult = "failed";
        diagnose("settings", String(e));
    }
}

const fmt = (v) => Number.isFinite(v) ? String(v) : "?";
const flag = (b) => b ? "on" : "off";

function sampleCount(asc, path, source = null) {
    let c;
    try { c = asc && cls(path); }
    catch (e) { return "?"; }
    const n = c ? effectCount(asc, c, source) : -1;
    return Number.isInteger(n) && n >= 0 ? n : "?";
}

function chaosSources(player, enemy, total) {
    const fromPlayer = sampleCount(enemy, CHAOS_GE, player);
    const self = sampleCount(enemy, CHAOS_GE, enemy);
    // Missing source must not fall back to an unfiltered count on the player.
    const onPlayer = enemy ? sampleCount(player, CHAOS_GE, enemy) : "?";
    const rest = total - fromPlayer - self;
    return " chaosFromPlayer=" + fromPlayer + " chaosSelf=" + self
        + " chaosUnresolved=" + (rest >= 0 && enemy !== player ? rest : "?")
        + " chaosOnPlayer=" + onPlayer;
}

function sampleTag(asc, name) {
    try {
        const value = asc && asc.HasMatchingGameplayTag(tag(name));
        return typeof value === "boolean" ? flag(value) : "?";
    }
    catch (e) { return "?"; }
}

function montagePath(pawn) {
    try {
        const montage = pawn.GetCurrentMontage();
        return (montage && KSL.GetPathName(montage)) || "?";
    }
    catch (e) { return "?"; }
}

// Diagnostics only. Neither an animation nor a changed sample is a hit.
function noteEnemies(pawn, playerAsc, blade) {
    const samples = {};
    let count = 0;
    try {
        const mode = "blade=" + blade + " lightning=" + flag(elec) + " buff=" + sampleCount(playerAsc, THUNDER_FX);
        if (mode !== state.lightningMode) {
            state.lightningMode = mode;
            log("LIGHTNING " + mode);
        }
        const list = pawn["Get SGame Hatred Manager Component"]().BeHatredList;
        const size = list.Num();
        if (!Number.isInteger(size) || size < 0)
            throw new Error("invalid enemy list size");
        let buffs, context;
        for (let i = 0; i < size; i++) {
            const enemy = list.Get(i);
            if (!enemy || !KSL.IsValid(enemy))
                continue;
            count++;
            if (!buffs)
                buffs = " iceBuff=" + sampleCount(playerAsc, ICE_FX) + " chaosBuff=" + sampleCount(playerAsc, CHAOS_FX);
            const asc = UE.AbilitySystemBlueprintLibrary.GetAbilitySystemComponent(enemy);
            const path = KSL.GetPathName(enemy);
            const read = name => asc ? fmt(attrOf(enemy, name)) : "?";
            const total = sampleCount(asc, CHAOS_GE);
            const data = "frost=" + read(FROST_ATTR) + " elec=" + read(ELEC_ATTR)
                + " shock=" + sampleCount(asc, ELEC_MOB) + " chaos=" + total
                + " shockTag=" + sampleTag(asc, SHOCK_TAG) + " thunder=" + read("Thunder_Accumulation")
                + " max=" + read("Infliction_Max") + " " + mode + chaosSources(playerAsc, asc, total)
                + " frostReduction=" + read("TakenReductionMultiplier_FrostAccumulation")
                + " elecReduction=" + read("TakenReductionMultiplier_ElectrifiedAccumulation")
                + " chaosReduction=" + read("TakenReductionMultiplier_Chaos")
                + " frostResist=" + sampleCount(asc, FROST_RESIST)
                + " ignite=" + read("Ignite_Accumulation") + " igniteGE=" + sampleCount(asc, IGNITE_GE)
                + " igniteDot=" + sampleCount(asc, IGNITE_DOT) + " bleed=" + read("Bleed_Accumulation")
                + " fire=" + flag(fire) + " chaosEnabled=" + flag(chaos)
                + (weaponFire.owned ? " fireKey=" + weaponFire.owned.id : "")
                + buffs
                + " frozenTag=" + sampleTag(asc, FROZEN_TAG) + " frozen=" + sampleCount(asc, FROST_MOB)
                + (weaponThunder.owned ? " thunderKey=" + weaponThunder.owned.id : "")
                + (weaponBleed.owned ? " bleedKey=" + weaponBleed.owned.id : "")
                + " bloodburst=" + read("BloodBurst_Accumulation")
                + " bleedAmp=" + read("Amplification_Bleed")
                + " bleedTaken=" + read("TakenReductionMultiplier_BleedAccumulation")
                + " burstTaken=" + read("TakenReductionMultiplier_BloodBurstAccumulation");
            samples[path] = data;
            if (state.samples[path] !== data) {
                if (!context)
                    context = " time=" + Date.now() + " ticks=" + ticks + " montage=" + montagePath(pawn)
                        + (weaponThunder.owned ? " elapsedMs=" + (Date.now() - weaponThunder.owned.start) : "");
                log("ACC " + data + context + " enemy=" + path);
            }
        }
        diagnose("enemies");
    }
    catch (e) {
        count = "?";
        diagnose("enemies", String(e));
    }
    state.samples = samples;
    return count;
}

function hasTag(asc, name, check) {
    try {
        const result = asc.HasMatchingGameplayTag(tag(name));
        if (check && typeof result !== "boolean")
            check.tagError = name + " returned " + result;
        return !!result;
    } catch (e) {
        if (check)
            check.tagError = name + " " + e;
        return false;
    }
}

function readMainGroup(pawn, main, i) {
    const group = main.Get(i).WeaponActors;
    const count = group.Num();
    if (count !== 1 && count !== 2)
        return;
    const actors = [], classes = [];
    for (let j = 0; j < count; j++) {
        const actor = group.Get(j);
        if (!actor || !KSL.IsValid(actor) || !actor.Slot || actor.Slot.TagName !== "Weapon.Slot.Main"
            || !(leadsToPawn(actor, pawn, "GetAttachParentActor") || leadsToPawn(actor, pawn, "GetOwner")))
            break;
        actors.push(actor);
        classes.push(actor.GetClass().GetName());
    }
    if (actors.length !== count || new Set(classes).size !== count)
        return;
    const weapon = mainWeapons.find(w => (w.dual === (count === 2) || (w.either && count === 1))
        && classes.every(c => w.classes.includes(c)));
    if (!weapon)
        return;
    // Keep the engine's order for MAIN logs. A dual group has a fixed recipient even when the array flips.
    const target = count === 1 ? actors[0] : actors[classes.indexOf(weapon.classes[0])];
    return { weapon, index: i, actors, classes, target, partner: actors.find(a => a !== target) };
}

// Only the two previously supported blades can use tag-only compatibility without a slot API.
function mainGroup(pawn, asc, check) {
    if (typeof pawn.GetCharacterWeaponsComponent !== "function") {
        const red = hasTag(asc, CHIREN, check), white = hasTag(asc, BAIYING, check);
        if (!check.tagError && red !== white)
            return { weapon: mainWeapons.find(w => w.tag === (red ? CHIREN : BAIYING)), via: "legacy-tag" };
        return;
    }
    const component = pawn.GetCharacterWeaponsComponent();
    if (!component || !KSL.IsValid(component))
        return;
    const map = component.RuntimeWeaponData;
    let main, slot;
    const max = map.GetMaxIndex();
    for (let i = 0; i < max; i++) {
        if (map.IsValidIndex(i) !== true)
            continue;
        let key;
        try { key = map.GetKey(i); }
        catch (e) { continue; }
        if (key.TagName === "Weapon.Slot.Main") {
            if (slot)
                return;
            slot = key;
            main = map.Get(key).Weapons;
        }
    }
    if (!main)
        return;
    const n = main.Num();
    const index = pending => {
        try {
            if (typeof component.GetCurrentWeaponIndex !== "function")
                return;
            const value = component.GetCurrentWeaponIndex(slot, pending);
            if (Number.isInteger(value))
                return value;
        }
        catch (e) { /* Some builds do not expose the index. */ }
    };
    const current = index(false), pending = index(true);
    check.indices = " current=" + (current ?? "?") + " pending=" + (pending ?? "?");
    check.switching = current !== undefined && pending !== undefined && current !== pending;
    const selected = check.switching ? pending : current;
    function readGroup(i) {
        const group = readMainGroup(pawn, main, i);
        if (group) {
            group.via = current === undefined ? "unique" : "index";
            if (i !== 0)
                group.zero = readMainGroup(pawn, main, 0);
        }
        return group;
    }
    if (selected !== undefined) {
        if (selected < 0 || selected >= n)
            return;
        const indexed = readGroup(selected);
        if (!indexed)
            return;
        if (!check.switching && hasTag(asc, indexed.weapon.tag, check))
            return check.tagError ? undefined : indexed;
        // Only retain the old blade for a known, enabled counterpart. Never activate on a partial match.
        const from = state.blade || (switchingFrom && switchingFrom.blade);
        const blade = activeBlade(indexed.weapon);
        if (!from || !blade || check.tagError)
            return;
        if (blade !== from || check.switching) {
            check.awaitingBlade = blade !== from;
            return;
        }
        // The tag changed first. Confirm the other group below, but wait for the index.
    }
    const matches = [];
    for (let i = 0; i < n; i++) {
        if (i === selected)
            continue;
        const group = readGroup(i);
        if (group && hasTag(asc, group.weapon.tag, check))
            matches.push(group);
    }
    if (selected !== undefined) {
        check.awaitingBlade = !check.tagError && matches.length === 1 && !!activeBlade(matches[0].weapon);
        return;
    }
    if (pending === undefined && !check.tagError && matches.length === 2 && (state.blade || switchingFrom)) {
        const blades = matches.map(group => activeBlade(group.weapon));
        check.awaitingBlade = blades.every(Boolean) && blades.includes(state.blade || switchingFrom.blade);
        return;
    }
    if (matches.length === 1 && !check.tagError && (pending === undefined || pending === matches[0].index))
        return matches[0];
}

function activeBlade(weapon) {
    if (weapon && weapon.enabled)
        return activeBladeId(weapon);
}

function activeBladeId(weapon) {
    return weapon.id === "ChiRen" ? "CHIREN" : weapon.id === "BaiYing" ? "BAIYING" : weapon.id;
}

let lastMain, switchingFrom;
function currentWeapon(pawn, asc, check) {
    let group;
    try { group = mainGroup(pawn, asc, check); }
    catch (e) { check.tagError = "main slot " + e; }
    const status = (group ? "id=" + group.weapon.id + " index=" + (group.index ?? "?")
        + " enabled=" + flag(group.weapon.enabled) + " via=" + group.via + " tag=" + group.weapon.tag
        + " classes=" + (group.classes || []).join(",")
        + " paths=" + (group.actors || []).map(actor => field(() => KSL.GetPathName(actor))).join(",")
        : "id=? via=" + (check.switching ? "switching" : "unknown"))
        + (check.indices || "");
    if (status !== lastMain) {
        log("MAIN ticks=" + ticks + " " + status);
        lastMain = status;
    }
    return group;
}

function notePawn(pawn, asc) {
    if (pawn !== state.pawnRef)
        buffProbes = {};
    lastMain = switchingFrom = undefined;
    state.pawnRef = pawn;
    state.ascRef = asc;
    state.apiSaid = false;
    state.retSaid = false;
    state.specSaid = false;
    state.fireDead = false;
    state.checkSaid = false;
    state.countSaid = false;
    state.blade = undefined;
    audit = undefined;
    state.lightningMode = undefined;
    state.owned = {}; // the handle BP_ApplyGameplayEffectToSelf gave us, per effect; only these are ours
    state.blind = {}; // a new pawn: nothing on it is known to be untracked
    state.kept = {}; // and nothing on it was left on with a handle that cannot be read back
    state.vfx = {}; // the last line said per effect, so it is written once and not every round
    state.chaosTag = false;
    state.iceTag = false;
    state.samples = {};
    log("pawn " + KSL.GetDisplayName(pawn));
}

// The lines that say what this build actually binds, once per pawn. Nothing here is required for the mod to work: each
// name is only printed, so one game run says which route exists. GetSetByCallerMagnitude is in the list on purpose and
// only as a typeof: it is not a blueprint function in UE 5.7, so it can never be called, and a call is what killed the
// ChiRen fire in the first game run.
function noteApis(asc) {
    if (state.apiSaid)
        return;
    state.apiSaid = true;
    let tagApi;
    try { tagApi = typeof UE.PBZAbilityBlueprintLibrary.AddLooseGameplayTag; } catch (e) { tagApi = "threw"; }
    const lib = UE.AbilitySystemBlueprintLibrary, niagara = UE.NiagaraFunctionLibrary;
    log("API toSelf=" + typeof asc.BP_ApplyGameplayEffectToSelf + " remove=" + typeof asc.RemoveActiveGameplayEffect
        + " count=" + typeof asc.GetGameplayEffectCount + " spec=" + typeof asc.MakeOutgoingSpec
        + " looseTag=" + tagApi);
    log("API libActive=" + typeof lib.IsActiveGameplayEffectHandleActive
        + " libAssign=" + typeof lib.AssignTagSetByCallerMagnitude
        + " libGetSBC=" + typeof lib.GetSetByCallerMagnitude
        + " ascActiveEffects=" + typeof asc.GetActiveEffects
        + " ascActiveWithTags=" + typeof asc.GetActiveEffectsWithAllTags
        + " spawnAttached=" + typeof (niagara && niagara.SpawnSystemAttached));
}

// The first handle says what PUerts hands back for FActiveGameplayEffectHandle: a struct or a number. That is not known
// without running the game, so it is printed once and the value is only ever handed back the way it came in.
function noteApiReturn(handle) {
    if (state.retSaid)
        return;
    state.retSaid = true;
    let text;
    try { text = String(handle); } catch (e) { text = "unprintable"; }
    log("API handle " + typeof handle + " / " + text);
}

// Is the copy this mod applied still on the player? A buff that ran out is gone and gets put back.
// IsActiveGameplayEffectHandleActive is a static function of the ability system blueprint library, not a method of the
// ability system: asking the ability system for it is what threw on every round of the first game run. If the library
// call is not there either, the class count answers instead. A count cannot tell our copy from the game's own, but it is
// still better than believing every copy is there forever; and a copy that goes off is always taken off by its handle.
function ownedActive(asc, key, path) {
    const handle = state.owned[key];
    if (handle === undefined)
        return false;
    const lib = UE.AbilitySystemBlueprintLibrary;
    if (typeof lib.IsActiveGameplayEffectHandleActive == "function") {
        try { return !!lib.IsActiveGameplayEffectHandleActive(handle); }
        catch (e) {
            if (!state.checkSaid) {
                state.checkSaid = true;
                log("handle check threw, asking the class count instead: " + e);
            }
        }
    }
    const c = cls(path);
    const n = c ? effectCount(asc, c) : -1;
    return n < 0 ? true : n > 0; // both routes out: keep believing this one, a second apply would stack the effect
}

// A false return can mean the copy already expired. Retry only if it still exists.
function dropGe(asc, key, path) {
    const handle = state.owned[key];
    if (handle === undefined)
        return undefined;
    try {
        if (asc.RemoveActiveGameplayEffect(handle, -1) === false && ownedActive(asc, key, path))
            return "remove returned false";
        state.owned[key] = undefined;
        return undefined;
    }
    catch (e) { return "remove threw: " + e; }
}

// Do not borrow a copy the game already owns. On expiry a fresh handle is saved.
function syncGe(asc, key, path, want) {
    if (state.blind[key] && want)
        return;
    if (want === ownedActive(asc, key, path) && (want || state.owned[key] === undefined))
        return;
    let bad, again = false;
    if (want) {
        const c = cls(path);
        if (!c)
            return;
        if (effectCount(asc, c) !== 0)
            return;
        again = state.owned[key] !== undefined; // a copy we held that is gone now: this apply puts it back
        try {
            state.owned[key] = asc.BP_ApplyGameplayEffectToSelf(c, 1, asc.MakeEffectContext());
            noteApiReturn(state.owned[key]);
        }
        catch (e) { bad = e; }
        if (!bad && !ownedActive(asc, key, path)) {
            state.blind[key] = true;
            say(key, "applied but not tracked");
            return;
        }
    }
    else
        bad = dropGe(asc, key, path);
    const after = ownedActive(asc, key, path);
    if (!bad && want && after)
        state.vfx.buffApplied = true;
    let line = after === want ? flag(after) : flag(after) + ", wanted " + flag(want);
    if (bad)
        line += ", " + (want ? "apply threw: " : "") + bad;
    else if (again && after)
        line += " (put back after it ran out)";
    say(key, line);
}

// one line per effect, said only when it changes, so a state that holds still is not written every round
function say(key, line) {
    if (line === state.vfx[key])
        return;
    state.vfx[key] = line;
    log("VFX " + key + " " + line);
}

// The ChiRen fire state, made permanent. The plain apply cannot carry a SetByCaller value and the game's own value is
// 15 s, so the spec is built here and the duration filled in by hand.
function lightFire(asc, c) {
    const first = !state.specSaid;
    state.specSaid = true;
    let spec, handle;
    try {
        spec = asc.MakeOutgoingSpec(c, 1, asc.MakeEffectContext());
        UE.AbilitySystemBlueprintLibrary.AssignTagSetByCallerMagnitude(spec, tag(SBC_FIRE), LONG_SECONDS);
        handle = asc.BP_ApplyGameplayEffectSpecToSelf(spec);
    }
    catch (e) {
        state.fireDead = true; // the spec does not survive the trip through JS on this build: stop asking every round
        log("FIRE the spec route threw, no fire on the ChiRen: " + e);
        return;
    }
    state.owned.fire = handle;
    state.kept.fire = false; // a new handle is read back like any other until it fails to be
    const n = effectCount(asc, c), shown = n < 0 ? "?" : n;
    if (first)
        log("API fire count=" + shown);
    // the handle is what decides: a count of 0 or -1 is not proof that the copy did not land. A handle that reads idle may
    // still be on the player, so it is kept and taken off by that handle; only a copy with no handle at all is given up.
    if (!ownedActive(asc, "fire", CHIREN_FIRE)) {
        state.fireDead = true; // never a second permanent fire beside one that may already be there
        if (handle === undefined) {
            state.owned.fire = undefined;
            log("FIRE the spec gave back no handle; a fire on the ChiRen cannot be tracked (count=" + shown + ")");
        }
        else {
            state.kept.fire = true; // the books hold a handle the game will not read back: never claim it came off
            log("FIRE the handle reads idle but is kept, so the fire can still be removed (count=" + shown + ")");
        }
        return;
    }
    noteApiReturn(state.owned.fire);
    say("fire", "on");
}

function dropFireGe(asc) {
    if (state.owned.fire === undefined)
        return;
    // the remove is tried even when the handle reads idle: a handle that reads idle may still be on the player, and a
    // remove that throws keeps the handle so the next round tries again instead of leaving a 1e7 s fire on for good
    const bad = dropGe(asc, "fire", CHIREN_FIRE);
    if (bad)
        say("fire", "still on, " + bad);
    else
        say("fire", state.kept.fire ? "off, remove sent, that handle cannot be read back" : "off");
}

// the game's own fire came on while the mod's copy was there: one fire state is enough, so the mod's copy comes off and
// the game's own copy runs. The mod puts its copy back once the game's copy is gone and the count is 0 again.
function yieldFire(asc) {
    const bad = dropGe(asc, "fire", CHIREN_FIRE);
    say("fire", bad ? "yield, " + bad : "yield (game has its own)");
}

// On the ChiRen only, and never a second copy beside the game's own.
function syncFireGe(asc, want) {
    if (!want) {
        dropFireGe(asc);
        return;
    }
    if (state.fireDead)
        return;
    const c = cls(CHIREN_FIRE);
    if (!c)
        return;
    const n = effectCount(asc, c);
    if (n >= 2 && ownedActive(asc, "fire", CHIREN_FIRE))
        yieldFire(asc);
    else if (n === 0 && !ownedActive(asc, "fire", CHIREN_FIRE))
        lightFire(asc, c);
}

// The fire state is a weapon buff: its Niagara systems live in the buff entries (WeaponBuffs.Buffs), not in the
// actor's own component list. The map is read at most once a second, from the buff object already held when a cache
// exists and otherwise from the weapon. It is never read every frame.
// LongChange is the one that pulses red every few seconds; the main fire is left alone.
// Deactivate is used instead of destroy so the effect can still clean up its own parts.
function partPath(part) {
    const asset = typeof part.GetAsset === "function" ? part.GetAsset() : part.Asset;
    return asset ? KSL.GetPathName(asset) : String(part.GetName());
}

const FLASH_MS = 1000;

function flashParts(buffs) {
    const parts = [];
    visitWeaponMap(buffs.Buffs, (key, buff) => {
        const list = buff.NiagaraComponents;
        for (let i = 0; list && i < list.Num(); i++) {
            const part = list.Get(i);
            if (field(() => partPath(part)).includes("LongChange"))
                parts.push(part);
        }
    });
    return parts;
}

function stopFireFlash(actor) {
    if (!actor || !oldObjectValid(actor)) return;
    const path = field(() => KSL.GetPathName(actor));
    let cached = state.vfx.flash;
    if (cached && cached.path !== path)
        cached = state.vfx.flash = undefined;
    // The carrying buff can change with no new sample: it may appear a frame late, be re-applied, or be removed
    // with RemoveWeaponBuff(id, false), which leaves the old Niagara objects valid. Normal fire alone creates no
    // sample, so without a cache the weapon itself is read, still at most once a second.
    const now = Date.now();
    if (now - ((cached ? cached.readAt : state.vfx.flashReadAt) || 0) >= FLASH_MS) {
        if (cached)
            cached.readAt = now;
        else
            state.vfx.flashReadAt = now;
        try {
            const buffs = cached ? cached.buffs : actor.WeaponBuffs;
            const parts = flashParts(buffs);
            if (cached)
                cached.parts = parts;
            else
                cached = state.vfx.flash = { path, buffs, parts, readAt: now };
        }
        catch (e) { say("fireFlash", "buffs failed: " + e); }
    }
    if (!cached) return;
    const names = [];
    let stopped = 0;
    for (const part of cached.parts) {
        if (!part || !oldObjectValid(part))
            continue;
        const name = field(() => partPath(part));
        names.push(name.split(".").pop());
        if (name.includes("LongChange") && typeof part.Deactivate === "function") {
            part.Deactivate();
            stopped++;
        }
    }
    say("fireFlash", "stopped " + stopped + " of [" + names.join(", ") + "]");
}

// The original ice, lightning and chaos effects include a second weapon mesh.
// Disable that emitter before activation, then spread only the particles along local Z.
const VFX = "/PBZVFXPack/VFX/BattleFX/";
const layers = {
    flame: ["Weapon/HeiShang/NS_Weapon_LongBlade_ChiRen_Full_101_Main", []],
    frost: ["FengXueDaoKe/NS_FengXueDaoKe_SlashBuff_401", ["Main", "FlowerEnergy", "FlowerEnergy001", "Minimal001"]],
    lightning: ["Weapon/FengLei/NS_Weapon_FengLei_LightningSwordPowerUp_202", ["Sword"]],
    burning: ["Weapon/ChaosBlade/NS_ChaoBlade_Weapon_601", ["NE_Model"]]
};

const weaponClasses = {
    CHIREN: "/PBZCombatAsset/ActorData/Players/Hun/Weapon/Long/BP_Weapon_Hun_ChiRen.BP_Weapon_Hun_ChiRen_C",
    BAIYING: "/PBZCombatAsset/ActorData/Players/Hun/Weapon/BaiYing/BP_Weapon_Hun_BaiYing.BP_Weapon_Hun_BaiYing_C"
};
const meshReported = {};

function leadsToPawn(actor, pawn, parent) {
    for (let node = actor; node && KSL.IsValid(node); node = node[parent]()) {
        if (node === pawn)
            return true;
    }
    return false;
}

function weaponPart(actor) {
    const mesh = actor.WeaponMesh;
    if (mesh && KSL.IsValid(mesh) && mesh.GetOwner() === actor)
        return mesh;
    const parts = actor.K2_GetComponentsByClass(UE.SkeletalMeshComponent.StaticClass());
    for (let i = 0; i < parts.Num(); i++) {
        const part = parts.Get(i);
        if (KSL.IsValid(part) && part.GetOwner() === actor && /^Weapon ?Mesh(?:_|$)/i.test(part.GetName()))
            return part;
    }
}

// The un-forged second sword is in the weapon group but not shown. An effect on it would float by the empty hand.
// The engine's hidden/visible flags reported it as shown, so only LuanYing's own tags are read.
function weaponShown(actor, asc, luanying) {
    if (!luanying)
        return true;
    const tianMiao = hasTag(asc, TIANMIAO_TAG), snapSoul = hasTag(asc, LUANYING_SNAP_TAG);
    const shown = tianMiao || snapSoul;
    const socket = field(() => String(actor.RootComponent.GetAttachSocketName()));
    const line = (shown ? "draw" : "skip") + " tianMiao=" + tianMiao + " snapSoul=" + snapSoul + " socket=" + socket;
    if (state.vfx.secondLine !== line) {
        state.vfx.secondLine = line;
        log("SECOND " + line);
    }
    return shown;
}

function describeWeapon(actor) {
    const path = obj => obj && KSL.IsValid(obj) ? KSL.GetPathName(obj) : "-";
    let info = path(actor);
    try {
        info += " class=" + actor.GetClass().GetName() + " owner=" + path(actor.GetOwner())
            + " parent=" + path(actor.GetAttachParentActor()) + " WeaponMesh=" + path(actor.WeaponMesh);
        const parts = actor.K2_GetComponentsByClass(UE.SkeletalMeshComponent.StaticClass());
        const names = [];
        for (let i = 0; i < parts.Num(); i++)
            names.push(path(parts.Get(i)));
        return info + " components=[" + names.join(", ") + "]";
    }
    catch (e) { return info + " components unavailable: " + e; }
}

function weaponMesh(pawn, blade) {
    const path = weaponClasses[blade];
    const actors = [], attached = [], owned = [];
    let failure;
    try {
        const cls = classCache[path] || (classCache[path] = UE.Class.Load(path));
        if (cls) {
            const out = puerts.$ref(UE.NewArray(UE.Actor));
            UE.GameplayStatics.GetAllActorsOfClass(pawn, cls, out);
            const list = puerts.$unref(out);
            for (let i = 0; i < list.Num(); i++) {
                const actor = list.Get(i);
                if (!actor || !KSL.IsValid(actor))
                    continue;
                actors.push(actor);
                if (leadsToPawn(actor, pawn, "GetAttachParentActor"))
                    attached.push(actor);
                else if (leadsToPawn(actor, pawn, "GetOwner"))
                    owned.push(actor);
            }
            // Prefer an attached weapon to an owned but unequipped copy. Never guess between equal candidates.
            const eligible = attached.length ? attached : owned;
            if (eligible.length === 1) {
                const mesh = weaponPart(eligible[0]);
                if (mesh)
                    return { actor: eligible[0], mesh };
            }
            failure = "matches=" + eligible.length;
        }
        else
            failure = "class not loaded";
    }
    catch (e) { failure = String(e); }
    if (!meshReported[blade]) {
        meshReported[blade] = true;
        if (!actors.length && typeof pawn.GetAttachedActors === "function") {
            const out = puerts.$ref(UE.NewArray(UE.Actor));
            try {
                pawn.GetAttachedActors(out, true, true);
                const list = puerts.$unref(out);
                for (let i = 0; i < list.Num(); i++) {
                    const actor = list.Get(i);
                    if (KSL.IsValid(actor))
                        actors.push(actor);
                }
            }
            catch (e) { failure += " attached query failed: " + e; }
        }
        log("MESH " + blade + " pawn=" + KSL.GetPathName(pawn) + " class=" + path + " " + failure
            + " actors=[" + actors.map(describeWeapon).join(" | ") + "]");
    }
}

// After travel, Puerts may reject a stale reference before IsValid can return false.
function oldObjectValid(obj) {
    try { return KSL.IsValid(obj); }
    catch (e) {
        if (String(e) === "Error: passing a invalid object")
            return false;
        throw e;
    }
}

function dropLayer(key) {
    const parts = state.particles[key];
    if (!parts)
        return;
    for (const part of parts) {
        if (oldObjectValid(part))
            part.K2_DestroyComponent(part);
    }
    delete state.particles[key];
    say(key, "off");
}

// Local LOD0 blade spans (cm). Asymmetric pairs use the class order in mainWeapons.
const bladeSpans = {
    WoodenSword: [20, 94], Tang: [20, 110], IronBlade: [30, 108, -7], Double: [15, 67],
    Long: [25, 165], GuiTouBlade: [40, 154, -10], ChiZheCanJian: [20, 105], ZhanMaBlade: [35, 155, -10],
    SnakeDual: [30, 115], RenOuQingTongJian: [20, 96], PoJun: [50, 155], SlitheringSword: [20, 130],
    BaiShanShuangJian: [15, 85], HorizontalBlade: [25, 145], YuuBlade: [20, 115, -5], Jigsaw: [25, 145],
    CiGuHunDun: [20, 112], ZiMingJian: [20, 105], LuanYing: [15, 65], HeiMoShang: [20, 110],
    JueYing: [15, 66], ChiZheZuiJian: [20, 110]
};
const secondSpans = { SnakeDual: [25, 75], LuanYing: [20, 95] };
const snakeBones = ["swBn_003", "swBn_011", "swBn_019", "swBn_027"];

function bladeLayout(blade, second, mesh) {
    if (weaponClasses[blade]) {
        const length = blade === "CHIREN" ? 180.15 : 195.18;
        return { points: [0.1, 0.35, 0.6, 0.85].map(t => [0, length * t]), flame: [0, 0], scale: 1.08 };
    }
    if (blade === "RenOuYanYueDao")
        return { points: [[-2, 110], [-8, 125], [-11, 140], [-25, 155]], flame: [-1, 108], scale: 0.278 };
    const [start, end, y = 0] = (second && secondSpans[blade]) || bladeSpans[blade];
    const points = [0, 1, 2, 3].map(i => [y * i / 3, start + (end - start) * i / 3]);
    let sockets;
    if (blade === "SlitheringSword" && typeof mesh.DoesSocketExist === "function"
        && snakeBones.every(name => mesh.DoesSocketExist(name)))
        sockets = snakeBones;
    return { points, sockets, flame: [0, start], scale: (end - start) / 180.15 };
}

function syncLayer(key, slot, mesh, blade, second) {
    const parts = state.particles[slot];
    if (parts && parts.mesh === mesh && parts.blade === blade && parts.every(p => oldObjectValid(p) && p.IsActive()))
        return;
    dropLayer(slot);
    const [asset, disabled] = layers[key];
    const system = UE.NiagaraSystem.Load(VFX + asset + "." + asset.split("/").pop());
    if (!system) {
        say(slot, "missing " + asset);
        return;
    }
    const layout = bladeLayout(blade, second, mesh);
    const flame = key === "flame";
    const points = flame ? [layout.flame] : layout.points;
    const rotation = flame && blade === "RenOuYanYueDao"
        ? UE.KismetMathLibrary.MakeRotFromZ(new UE.Vector(0, -20, 46)) : new UE.Rotator(0, 0, 0);
    const spawned = [];
    try {
        for (let i = 0; i < points.length; i++) {
            const socket = !flame && layout.sockets && layout.sockets[i];
            const [y, z] = socket ? [0, 0] : points[i];
            const part = UE.NiagaraFunctionLibrary.SpawnSystemAttached(system, mesh, socket || "None",
                new UE.Vector(0, y, z), rotation,
                UE.EAttachLocation.KeepRelativeOffset, false, false, UE.ENCPoolMethod.None, false);
            if (!part)
                throw new Error("spawn failed");
            spawned.push(part);
            for (const emitter of disabled)
                part.SetEmitterEnable(emitter, false);
            // Keep a single motion trail near the middle of the blade.
            if (key === "frost" && i !== 2)
                part.SetEmitterEnable("FireDrak003", false);
            if (key === "flame")
                part.SetRelativeScale3D(new UE.Vector(1, 1, layout.scale));
            else if (key === "frost" && blade === "CHIREN")
                part.SetRelativeScale3D(new UE.Vector(1.3, 1.3, 1));
            else if ((key === "frost" || key === "burning") && layout.scale < 1)
                part.SetRelativeScale3D(new UE.Vector(1, 1, layout.scale));
            part.Activate(true);
        }
    }
    catch (e) {
        for (const part of spawned)
            part.K2_DestroyComponent(part);
        throw e;
    }
    spawned.mesh = mesh;
    spawned.blade = blade;
    state.particles[slot] = spawned;
    say(slot, "on " + blade + " x" + spawned.length + " mesh=" + field(() => KSL.GetPathName(mesh))
        + " layout=" + (flame ? points + " scale=" + layout.scale : (layout.sockets || points).join("/")));
}

function field(read) {
    try {
        const value = read();
        return value === undefined || value === null || value === "" ? "?" : String(value);
    }
    catch (e) { return "?"; }
}

function weaponModifiers(actor, snapshot) {
    const rows = [];
    try {
        snapshot.buffs = actor.WeaponBuffs;
        const map = snapshot.buffs.Buffs;
        const max = map.GetMaxIndex();
        if (!Number.isInteger(max) || max < 0)
            return undefined;
        for (let i = 0; i < max; i++) {
            try {
                const valid = map.IsValidIndex(i);
                if (valid === false)
                    continue;
                const key = valid === true ? map.GetKey(i) : undefined;
                if (!Number.isInteger(key)) {
                    rows.push("?");
                    continue;
                }
                const buff = map.Get(key);
                try {
                    const list = buff.Modifiers.Modifiers;
                    const size = list.Num();
                    if (!Number.isInteger(size) || size < 0)
                        rows.push("?");
                    for (let j = 0; Number.isInteger(size) && j < size; j++) {
                        let m;
                        try { m = list.Get(j); }
                        catch (e) { rows.push("?"); continue; }
                        const attack = field(() => m.AttackTag.TagName);
                        rows.push([attack, field(() => m.OriginAttackTag.TagName),
                            field(() => fmt(m.ModifyType)), field(() => fmt(m.Value))]);
                        if (attack === "Damage.Attack.Target.LightningDamage" || attack === "Damage.Attack.Target.ElectrifiedAccumulation")
                            snapshot.lightning.push(attack + " key=" + key + " handle=" + field(() => fmt(m.Handle)));
                    }
                }
                catch (e) { rows.push("?"); }
                // The flash list must not depend on the modifier list being readable.
                try {
                    const parts = buff.NiagaraComponents;
                    for (let j = 0; parts && j < parts.Num(); j++) {
                        const part = parts.Get(j);
                        if (field(() => partPath(part)).includes("LongChange"))
                            snapshot.flash.push(part);
                    }
                }
                catch (e) { snapshot.flashOk = false; }
            }
            catch (e) { snapshot.flashOk = false; rows.push("?"); }
        }
        return rows;
    }
    catch (e) { snapshot.flashOk = false; return undefined; }
}

const elements = {
    ice: [ICE_FX, ["FrostAccumulation"], 0.5],
    thunder: [THUNDER_FX, ["ElectrifiedAccumulation", "LightningDamage"], 0.5],
    chaos: [CHAOS_FX, ["ChaosDamage"], 0.1]
};
const SETTLE_MS = 1500, FINAL_MS = 3500;
let audit;

function auditLog(message) {
    log("VERIFY time=" + Date.now() + " ticks=" + ticks + " blade=" + state.blade + " " + message);
}

// Only complete, unambiguous rows can establish absence. Values are native floats.
function modifierStatus(rows) {
    if (!rows || !rows.length || rows.some(row => row.includes("?")))
        return;
    const result = {};
    for (const key in elements) {
        const [, targets, value] = elements[key];
        let found = 0;
        for (const target of targets) {
            const hits = rows.filter(row => row[0] === "Damage.Attack.Target." + target);
            if (hits.some(row => row[1] !== "Damage.Attack.Target.ElementDamage" || row[2] !== "2"
                || Math.fround(Number(row[3])) !== Math.fround(value)))
                return;
            if (hits.length)
                found++;
        }
        if (found && found !== targets.length)
            return;
        result[key] = found > 0;
    }
    return result;
}

// The normal expiry fallback can only prove a class exists. Replacement needs the exact handle.
function verifiedHandle(key) {
    const h = state.owned[key], asc = state.ascRef;
    if (!h || state.blind[key] || (key === "chaos" && !hasTag(asc, CHAOS_FIRE_TAG)) || (key === "ice" && !hasTag(asc, CHAOS_ICE_TAG)))
        return;
    try {
        if (UE.AbilitySystemBlueprintLibrary.IsActiveGameplayEffectHandleActive(h) === true
            && sampleCount(asc, elements[key][0]) === 1)
            return h;
    }
    catch (e) { return undefined; }
}

function auditPhase(identity) {
    if (!audit)
        return;
    const now = Date.now();
    if (audit.post) {
        if (identity !== audit.identity) {
            auditLog("unknown weapon changed after request");
            audit = undefined;
        }
        else if (!audit.checked)
            return "after";
        else if (now >= audit.post)
            return "final";
        return;
    }
    if (now > audit.deadline) {
        auditLog("unknown timeout");
        audit = undefined;
        return;
    }
    if (!identity || identity.includes("?") || identity !== audit.identity) {
        audit.identity = identity && !identity.includes("?") ? identity : undefined;
        audit.since = now;
        audit.first = undefined;
        audit.waiting = false;
        return;
    }
    if (now - audit.since >= SETTLE_MS)
        return audit.first ? "confirm" : "verify";
}

function checkModifiers(phase, status) {
    if (audit.post) {
        for (const key of audit.requested)
            auditLog(phase + " " + key + " " + (!status ? "unknown" : status[key] ? "restored" : "still missing"));
        audit.checked = true;
        if (phase === "final")
            audit = undefined;
        return;
    }
    if (!status) {
        audit.first = undefined;
        if (!audit.waiting)
            auditLog(phase + " unknown modifiers");
        audit.waiting = true;
        return;
    }
    audit.waiting = false;
    const enabled = { ice: frost, thunder: elec, chaos };
    const candidates = {};
    for (const key in enabled) {
        if (!enabled[key])
            continue;
        if (!status[key])
            candidates[key] = verifiedHandle(key);
        auditLog(phase + " " + key + " " + (status[key] ? "present"
            : candidates[key] ? "missing" : "unknown ownership"));
    }
    if (phase === "verify") {
        audit.first = candidates;
        return;
    }
    // Consume the window before any engine calls. A failed removal never authorizes a second copy.
    const current = audit;
    audit = undefined;
    current.requested = [];
    for (const key in candidates) {
        const h = candidates[key];
        if (key === "thunder" || !h || h !== current.first[key])
            continue;
        auditLog("request " + key);
        try {
            if (state.ascRef.RemoveActiveGameplayEffect(h, -1) !== true) {
                auditLog("remove refused " + key);
                continue;
            }
            state.owned[key] = undefined;
            syncGe(state.ascRef, key, elements[key][0], true);
            current.requested.push(key);
        }
        catch (e) { auditLog("request failed " + key + " " + e); }
    }
    if (current.requested.length) {
        current.post = Date.now() + FINAL_MS;
        audit = current;
    }
}

function weaponSnapshot(actor) {
    const snapshot = { lightning: [], flash: [], flashOk: true };
    const rows = weaponModifiers(actor, snapshot);
    snapshot.rows = rows;
    snapshot.values = rows ? "[" + rows.map(row => row === "?" ? row : row.join("/")).sort().join(", ") + "]" : "?";
    if (!rows || rows.some(row => row === "?" || row[0] === "?"))
        snapshot.lightning.push("?");
    return snapshot;
}

let buffProbes = {};
function noteBuffApis(component, actor, buffs, path) {
    function report(target, obj) {
        const types = ["AddWeaponBuffWithNiagaraComponents", "RemoveWeaponBuff", "GetAttackDataModifiers"]
            .map(name => name + "=" + field(() => typeof obj[name]));
        log("BUFF_API ticks=" + ticks + " target=" + target + " " + types.join(" ") + " actorPath=" + path);
    }
    if (!buffProbes.player) {
        buffProbes.player = true;
        const helper = UE.WeaponBuffsHelper;
        report("WeaponBuffsHelper", helper);
        report("component", component);
    }
    if (buffProbes.CHIREN && buffProbes.BAIYING)
        return;
    const cls = field(() => actor.GetClass().GetName());
    const blade = Object.keys(weaponClasses).find(key => weaponClasses[key].endsWith("." + cls));
    if (blade && !buffProbes[blade]) {
        buffProbes[blade] = true;
        report(blade, actor);
        report(blade + ".WeaponBuffs", buffs);
    }
}

function weaponList(list, label, describe) {
    const n = list.Num();
    if (!Number.isInteger(n) || n < 0)
        return "?";
    const entries = [];
    for (let i = 0; i < n; i++)
        entries.push(label + "=" + i + " " + field(() => describe(list.Get(i))));
    return "[" + entries.join(" | ") + "]";
}

// Read only the current player's component. A slot reference alone does not establish ownership.
function weaponSlots(pawn, selected, snapshot) {
    function describe(actor, slot) {
        if (!leadsToPawn(actor, pawn, "GetAttachParentActor") && !leadsToPawn(actor, pawn, "GetOwner"))
            return "?";
        const data = actor === selected ? snapshot : weaponSnapshot(actor);
        const path = field(() => KSL.GetPathName(actor));
        if (slot === "Weapon.Slot.Main")
            noteBuffApis(component, actor, data.buffs, path);
        return "path=" + path
            + " display=" + field(() => fmt(actor.WeaponDisplayIndex))
            + " values=" + data.values + " lightning=" + flag(elec)
            + " ids=[" + data.lightning.join(", ") + "]";
    }
    const component = pawn.GetCharacterWeaponsComponent();
    if (!KSL.IsValid(component))
        return "?";
    const map = component.RuntimeWeaponData;
    const max = map.GetMaxIndex();
    if (!Number.isInteger(max) || max < 0)
        return "?";
    const slots = [];
    for (let i = 0; i < max; i++) {
        try {
            const valid = map.IsValidIndex(i);
            if (valid === false)
                continue;
            if (valid !== true) {
                slots.push("?");
                continue;
            }
            const key = map.GetKey(i);
            const name = field(() => key.TagName);
            const weapons = field(() => weaponList(map.Get(key).Weapons, "weapon",
                item => "actors=" + weaponList(item.WeaponActors, "actor", actor => describe(actor, name))));
            const slot = "slot=" + name + " weapons=" + weapons;
            if (name === "Weapon.Slot.Main")
                slots.unshift(slot);
            else
                slots.push(slot);
        }
        catch (e) { slots.push("?"); }
    }
    return "[" + slots.join(" | ") + "]";
}

let lastSlotTick;
function noteSlots(pawn, blade, stamp, sample, selected, snapshot) {
    lastSlotTick = ticks;
    const id = field(() => pawn.CurrentWeaponID);
    log("SLOTS" + stamp + " blade=" + blade + sample
        + " CurrentWeapon=" + field(() => fmt(pawn.CurrentWeapon))
        + " CurrentWeaponID=" + (id === "[object Object]" ? "?" : id)
        + " slots=" + field(() => weaponSlots(pawn, selected, snapshot)));
}

function noteWeapon(pawn, blade, weapon) {
    const key = "blade=" + blade + (weapon ? " actor=" + weaponId(weapon.actor) + " mesh=" + weaponId(weapon.mesh) : " waiting");
    const paths = weapon ? " actorPath=" + field(() => KSL.GetPathName(weapon.actor))
        + " meshPath=" + field(() => KSL.GetPathName(weapon.mesh)) : "";
    if (state.vfx.weapon !== key) {
        state.vfx.weapon = key;
        log("WEAPON time=" + Date.now() + " ticks=" + ticks + " " + key + paths);
    }
    if (!weapon) {
        state.vfx.modifierKey = undefined;
        for (const effect of weaponEffects)
            if (effect.window)
                effect.window.identity = undefined;
        auditPhase(undefined);
        return;
    }
    // Wrapper IDs may change between ticks. Only stable weapon fields trigger a map read.
    const identity = "blade=" + blade + paths + " slot=" + field(() => weapon.actor.Slot.TagName)
        + " index=" + field(() => fmt(weapon.actor.WeaponDisplayIndex))
        + " frost=" + flag(frost) + " elec=" + flag(elec) + " chaos=" + flag(chaos) + " fire=" + flag(fire) + " bleed=" + flag(bleed);
    const changed = state.vfx.modifierKey !== identity || state.vfx.buffApplied;
    const phase = auditPhase(identity);
    if (changed || state.vfx.recheck || phase) {
        const snapshot = weaponSnapshot(weapon.actor);
        // A failed or partial read must not replace a cache that still works.
        if (snapshot.rows && snapshot.flashOk)
            state.vfx.flash = { path: field(() => KSL.GetPathName(weapon.actor)), buffs: snapshot.buffs, parts: snapshot.flash, readAt: 0 };
        const partner = phase && weapon.partner && weaponSnapshot(weapon.partner);
        const status = phase && modifierStatus(partner
            ? snapshot.rows && partner.rows && snapshot.rows.concat(partner.rows) : snapshot.rows);
        if (changed || state.vfx.recheck || status || !audit.waiting) {
            const stamp = " time=" + Date.now() + " ticks=" + ticks;
            const sample = " sample=" + (phase || (changed ? "event" : "recheck"));
            log("MODIFIERS" + stamp + " " + identity + sample + " values=" + snapshot.values);
            noteSlots(pawn, blade, stamp, sample, weapon.actor, snapshot);
        }
        if (phase)
            checkModifiers(phase, status);
    }
    state.vfx.modifierKey = identity;
    state.vfx.recheck = changed;
    state.vfx.buffApplied = false;
    for (const effect of weaponEffects)
        if (effect.enabled(blade) && !effect.owned)
            syncWeaponBuff(effect, pawn, blade, weapon, identity.includes("?") ? undefined : identity);
}

function syncParticles(pawn, asc, blade, group) {
    const wanted = { flame: weaponFire.enabled(blade), frost, lightning: elec, burning: chaos };
    // Combat effects (bleed has no look) also need noteWeapon; appearance stays controlled by wanted.
    const buffWanted = weaponEffects.some(effect => effect.enabled(blade));
    const sampled = blade && (Object.values(wanted).some(Boolean) || buffWanted);
    let mesh, secondMesh, flashActor = group?.target;
    if (sampled) {
        let weapon;
        try {
            if (group && group.actors) {
                const actor = group.target, part = weaponPart(actor);
                if (part)
                    weapon = { actor, mesh: part, partner: group.partner };
            }
            else
                weapon = weaponMesh(pawn, blade);
            mesh = weapon && weapon.mesh;
            flashActor = (weapon && weapon.actor) || flashActor;
            say("mesh", mesh ? "on " + blade : "waiting for " + blade);
        }
        catch (e) { say("mesh", "lookup failed: " + e); }
        noteWeapon(pawn, blade, weapon);
        if (group?.partner) {
            try {
                const part = weaponPart(group.partner);
                if (part && weaponShown(group.partner, asc, blade === "LuanYing"))
                    secondMesh = part;
                else
                    say("secondary", part ? "not shown, no effect" : "no mesh");
            }
            catch (e) { say("secondary", "lookup failed: " + e); }
        }
    }
    else {
        state.vfx.weapon = undefined;
        state.vfx.modifierKey = undefined;
    }
    if (fire && blade === "CHIREN") {
        let flash = flashActor;
        // A build without the weapons component gives no blade actor. Find it with the same one-second limit as
        // the buff read inside stopFireFlash.
        const now = Date.now();
        if (!flash && !sampled && now - (state.vfx.flashActorAt || 0) >= FLASH_MS) {
            state.vfx.flashActorAt = now;
            const weapon = weaponMesh(pawn, blade);
            flash = weapon && weapon.actor;
        }
        stopFireFlash(flash);
    }
    for (const second of [false, true]) {
        const parent = second ? secondMesh : mesh;
        for (const key in layers) {
            const slot = second ? "second-" + key : key;
            try {
                if (parent && (!second || parent !== mesh) && wanted[key])
                    syncLayer(key, slot, parent, blade, second);
                else
                    dropLayer(slot);
            }
            catch (e) { say(slot, "failed: " + e); }
        }
    }
}

// Only the numerical Chaos buffs need these tags. Do not impersonate the ChaosBlade weapon.
function syncLooseTag(pawn, asc, name, key, want) {
    const have = hasTag(asc, name);
    if (!have)
        state[key] = false;
    try {
        if (want && !have) {
            UE.PBZAbilityBlueprintLibrary.AddLooseGameplayTag(pawn, tag(name), false);
            state[key] = true;
        }
        else if (!want && state[key]) {
            UE.PBZAbilityBlueprintLibrary.RemoveLooseGameplayTag(pawn, tag(name), false);
            state[key] = false;
        }
    }
    catch (e) { say(key, "failed: " + e); }
    return hasTag(asc, name);
}


// Look before applying a player buff. Never treat rows from a live handle as a reason to drop it.
function needsPlayerEffect(group, key, wanted) {
    if (!wanted || !group.actors || ownedActive(state.ascRef, key, elements[key][0]))
        return wanted;
    if (!group.tags)
        group.tags = new Set(group.actors.flatMap(actor => (weaponSnapshot(actor).rows || ["?"]).map(row => row[0])));
    return !group.tags.has("?") && !elements[key][1].some(t => group.tags.has("Damage.Attack.Target." + t));
}

function syncPlayer(pawn, asc, blade, group) {
    const wantChaos = needsPlayerEffect(group, "chaos", !!blade && chaos);
    const wantIce = needsPlayerEffect(group, "ice", !!blade && frost);
    const readyChaos = pawn && syncLooseTag(pawn, asc, CHAOS_FIRE_TAG, "chaosTag", wantChaos);
    const readyIce = pawn && syncLooseTag(pawn, asc, CHAOS_ICE_TAG, "iceTag", wantIce);
    syncGe(asc, "ice", ICE_FX, wantIce && readyIce);
    // MengHua may write to group zero regardless of the selected index.
    const thunder = !!blade && elec && (!group.index || group.zero?.weapon.enabled);
    const usePlayer = !!thunder && (!weaponThunder.owned || state.owned.thunder !== undefined)
        && needsPlayerEffect(group, "thunder", true)
        && (!group.index || needsPlayerEffect(group.zero, "thunder", true));
    syncGe(asc, "thunder", THUNDER_FX, usePlayer);
    syncGe(asc, "chaos", CHAOS_FX, wantChaos && readyChaos);
    syncFireGe(asc, fire && blade === "CHIREN");
    syncParticles(pawn, asc, blade, group);
}

// Handles belong to the old ASC. Loose tag calls, unlike handle removal, resolve the actor's current ASC.
function releasePlayer(check = {}) {
    const pawn = state.pawnRef, asc = state.ascRef;
    check.stage = "cleanup-old-asc";
    if (!oldObjectValid(asc)) {
        check.stage = "cleanup-particles";
        syncParticles(undefined, undefined, undefined, undefined);
        return !Object.keys(state.particles).length;
    }
    check.stage = "cleanup-old-player";
    const attached = oldObjectValid(pawn) && UE.AbilitySystemBlueprintLibrary.GetAbilitySystemComponent(pawn) === asc;
    check.stage = "cleanup-effects";
    syncPlayer(attached ? pawn : undefined, asc, undefined);
    return !Object.values(state.owned).some(h => h !== undefined) && !(attached && (state.chaosTag || state.iceTag))
        && !Object.keys(state.particles).length;
}

function effectCount(asc, c, source = null) {
    try {
        const n = asc.GetGameplayEffectCount(c, source, false);
        return typeof n === "number" && Number.isFinite(n) ? n : -1; // a broken answer is unknown, never 0
    }
    catch (e) {
        if (!state.countSaid) {
            state.countSaid = true;
            log("API count threw: " + e);
        }
        return -1;
    }
}

function startRun() {
    state.fireDead = false;
    state.blind = {};
    log("ON fire=" + flag(fire) + " frost=" + flag(frost) + " elec=" + flag(elec) + " chaos=" + flag(chaos) + " bleed=" + flag(bleed));
}

// switch off: everything of ours comes off; states already on an enemy run out by themselves
function endRun() {
    state.blade = undefined;
    log("OFF");
}

function checkPlayer(check) {
    const previousElec = elec;
    readSettings();
    check.stage = "game";
    if (!gameInstance || !KSL.IsValid(gameInstance))
        return "no-game";
    check.stage = "player";
    const pawn = UE.GameplayStatics.GetPlayerCharacter(gameInstance, 0);
    check.player = pawn ? objectId(pawn) : "none";
    if (!pawn)
        return "no-player";
    check.stage = "asc";
    const asc = UE.AbilitySystemBlueprintLibrary.GetAbilitySystemComponent(pawn);
    check.asc = asc ? objectId(asc) : "none";
    if (!asc)
        return "no-asc";
    if (pawn !== state.pawnRef || asc !== state.ascRef) {
        if (state.ascRef && !releasePlayer(check))
            return "cleanup-wait";
        check.stage = "pawn";
        notePawn(pawn, asc);
    }
    check.stage = "apis";
    noteApis(asc);
    check.stage = "weapon";
    const group = currentWeapon(pawn, asc, check);
    const blade = group && activeBlade(group.weapon);
    diagnose("weapon", check.tagError);
    check.blade = blade || (check.tagError ? "?" : "none");
    for (const effect of weaponEffects) {
        if (!on || !effect.enabled(blade) || !blade || check.tagError || blade !== state.blade)
            effect.window = undefined;
        if (effect.owned && check.tagError)
            forgetWeaponBuff(effect, "unconfirmed blade unreadable");
        if (effect.owned)
            reviewWeaponBuff(effect, !on ? "off" : blade !== effect.owned.blade || group?.target !== effect.owned.target ? "switch"
                : !effect.enabled(blade) ? effect.name + "-off" : undefined);
    }
    const now = Date.now();
    if (switchingFrom && now > switchingFrom.until)
        switchingFrom = undefined;
    const previousBlade = state.blade || (switchingFrom && switchingFrom.blade);
    if (!on || !check.awaitingBlade || settingsResult === "failed")
        switchingFrom = undefined;
    else if (state.blade)
        switchingFrom = { blade: state.blade, until: now + SETTLE_MS };
    const options = [frost, elec, chaos].join();
    if (!on || !blade || check.tagError || settingsResult === "failed" || !(frost || elec || chaos))
        audit = undefined;
    else if (previousBlade && blade !== previousBlade)
        audit = { options, deadline: Date.now() + 12000 };
    else if (audit && audit.options !== options)
        audit = undefined;
    const bladeChanged = blade !== state.blade;
    if (on && bladeChanged) {
        state.blade = blade;
        log("BLADE " + (blade || "none: no active weapon effects"));
    }
    if (on !== applied) {
        applied = on;
        if (on)
            startRun();
        else
            endRun();
    }
    check.stage = "sync";
    syncPlayer(pawn, asc, on ? blade : undefined, group);
    if (on && blade) {
        if ((bladeChanged || previousElec !== elec) && lastSlotTick !== ticks) {
            const reason = previousElec !== elec ? "lightning-" + flag(elec) : "blade";
            noteSlots(pawn, blade, " time=" + Date.now() + " ticks=" + ticks, " sample=" + reason);
        }
        check.stage = "enemies";
        check.enemies = noteEnemies(pawn, asc, blade);
    }
    else {
        state.samples = {};
        state.lightningMode = undefined;
    }
    return !on ? "off" : check.tagError ? "weapon-error" : blade ? "running" : "other";
}

const weaponThunder = { name: "thunder", close: "closeThunder", enabled: () => elec,
    targets: ["Damage.Attack.Target.ElectrifiedAccumulation", "Damage.Attack.Target.LightningDamage"], value: 0.5 };
const weaponFire = { name: "fire", close: "closeWeaponFire", enabled: blade => fire && blade && blade !== "CHIREN",
    targets: ["Damage.Attack.Target.FireDamage"], value: Math.fround(0.3) };
const weaponBleed = { name: "bleed", close: "closeWeaponBleed", enabled: () => bleed,
    targets: ["Damage.Attack.Target.BleedAccumulation"], value: 0.5 };
const weaponEffects = [weaponThunder, weaponFire, weaponBleed];

function weaponLog(effect, text) {
    log("WEAPON_" + effect.name.toUpperCase() + " ticks=" + ticks + " " + text);
}

function requireWeapon(ok, reason) {
    if (!ok)
        throw new Error(reason);
}

function visitWeaponMap(map, visit) {
    const max = map.GetMaxIndex();
    requireWeapon(Number.isInteger(max) && max >= 0, "invalid map size");
    for (let i = 0; i < max; i++) {
        const valid = map.IsValidIndex(i);
        requireWeapon(typeof valid === "boolean", "invalid map index");
        if (valid) {
            const key = map.GetKey(i);
            visit(key, map.Get(key));
        }
    }
}

function sourceBlade(effect, { pawn, target, partner, blade, asc, donor }, adding) {
    requireWeapon(KSL.IsValid(gameInstance) && KSL.IsValid(pawn) && KSL.IsValid(asc)
        && UE.GameplayStatics.GetPlayerCharacter(gameInstance, 0) === pawn
        && UE.AbilitySystemBlueprintLibrary.GetAbilitySystemComponent(pawn) === asc, "player changed");
    if (adding)
        requireWeapon(mainGroup(pawn, asc, {})?.target === target, "blade changed");
    let main;
    const component = pawn.GetCharacterWeaponsComponent();
    requireWeapon(KSL.IsValid(component), "missing weapons component");
    visitWeaponMap(component.RuntimeWeaponData, (slot, data) => {
        const name = slot.TagName;
        requireWeapon(typeof name === "string" && name, "unknown slot");
        if (name === "Weapon.Slot.Main") {
            requireWeapon(!main, "duplicate main slot");
            main = data.Weapons;
        }
    });
    const count = main.Num();
    requireWeapon(Number.isInteger(count) && count > 0, "invalid main weapons");
    let found, other;
    for (let i = 0; i < count; i++) {
        const group = readMainGroup(pawn, main, i);
        if (group && group.target === target) {
            requireWeapon(!found && activeBladeId(group.weapon) === blade
                && group.partner === partner, "changed group");
            found = group;
        }
        else if (effect === weaponThunder && count === 2 && group && group.weapon.enabled)
            other = group;
    }
    requireWeapon(found, "selected weapon changed");
    if (donor)
        requireWeapon(KSL.IsValid(donor) && (leadsToPawn(donor, pawn, "GetAttachParentActor")
            || leadsToPawn(donor, pawn, "GetOwner")), "foreign source");
    return other;
}

function matchesRows(effect, rows) {
    return rows.length === effect.targets.length && effect.targets.every(target => rows.some(([attack, origin, type, value, handle]) =>
        attack === target && origin === "Damage.Attack.Target.ElementDamage" && type === 2 && value === effect.value && handle === 0));
}

function makeModifiers(effect) {
    const modifiers = new UE.AttackDataModifiers();
    for (const name of effect.targets) {
        const row = new UE.AttackDataModifier();
        row.Handle = 0;
        row.AttackTag = tag(name);
        row.OriginAttackTag = tag("Damage.Attack.Target.ElementDamage");
        row.ModifyType = 2;
        row.Value = effect.value;
        modifiers.Modifiers.Add(row);
    }
    requireWeapon(matchesRows(effect, weaponRows(modifiers)), "invalid " + effect.name + " modifier");
    return modifiers;
}

function weaponRows(modifiers) {
    const list = modifiers.Modifiers;
    const n = list.Num();
    requireWeapon(Number.isInteger(n) && n >= 0, "invalid buff size");
    const rows = [];
    for (let i = 0; i < n; i++) {
        const m = list.Get(i), attack = m.AttackTag.TagName, origin = m.OriginAttackTag.TagName;
        const type = m.ModifyType, value = m.Value, handle = m.Handle;
        requireWeapon(typeof attack === "string" && attack && attack !== "?" && typeof origin === "string" && origin && origin !== "?"
            && Number.isInteger(type) && Number.isFinite(value) && Number.isInteger(handle), "incomplete modifier");
        rows.push([attack, origin, type, value, handle]);
    }
    return rows;
}

// Copy only primitive values for comparisons. Keep the live modifier struct solely for the immediate call.
function weaponBuffs(actor, source) {
    const buffs = [];
    visitWeaponMap(actor.WeaponBuffs.Buffs, (key, buff) => {
        requireWeapon(Number.isInteger(key) && !buffs.some(b => b.key === key), "invalid buff key");
        const modifiers = buff.Modifiers, rows = weaponRows(modifiers), particles = buff.NiagaraComponents.Num();
        requireWeapon(Number.isInteger(particles) && particles >= 0, "invalid particle count");
        const entry = { key, particles, rows };
        buffs.push(entry);
        if (source && hasWeaponEffect(weaponThunder, entry))
            source.push({ actor, key, modifiers, rows });
    });
    return buffs.sort((a, b) => a.key - b.key);
}

function hasWeaponEffect(effect, buff) {
    return buff.rows.some(row => effect.targets.includes(row[0]));
}

function groupEvidence(partner, other, source) {
    return JSON.stringify([partner && weaponBuffs(partner), other && weaponBuffs(other.target, source),
        other?.partner && weaponBuffs(other.partner, source)]);
}

function syncWeaponBuff(effect, pawn, blade, { actor: target, partner }, identity) {
    const asc = state.ascRef;
    const now = Date.now();
    if (!effect.window || effect.window.target !== target || effect.window.partner !== partner || effect.window.asc !== asc || effect.window.pawn !== pawn)
        effect.window = { pawn, asc, target, partner, blade, identity, since: now };
    const w = effect.window;
    if (w.attempted)
        return;
    if (!identity || w.identity !== identity || settingsResult !== "ok") {
        w.identity = identity;
        w.since = now;
        w.first = undefined;
        return;
    }
    if (now - w.since < SETTLE_MS)
        return;
    try {
        const thunder = effect === weaponThunder;
        const handle = thunder && verifiedHandle("thunder");
        requireWeapon(!thunder || handle || (state.owned.thunder === undefined && !state.blind.thunder
            && sampleCount(asc, THUNDER_FX) === 0), "unverified player thunder");
        requireWeapon(UE.NiagaraComponent, "missing particle array binding");
        const other = sourceBlade(effect, w, true);
        const before = weaponBuffs(target);
        if (before.some(b => b.key === w.retired || hasWeaponEffect(effect, b))
            || (partner && weaponBuffs(partner).some(b => hasWeaponEffect(effect, b)))) {
            w.first = undefined;
            return;
        }
        const candidates = [];
        const origin = groupEvidence(partner, other, candidates);
        // A readable but unsuitable reserve stays untouched. An unreadable map throws before this point.
        const source = candidates.length === 1 && matchesRows(weaponThunder, candidates[0].rows) ? candidates[0] : {};
        requireWeapon(typeof target.AddWeaponBuffWithNiagaraComponents === "function"
            && typeof target.RemoveWeaponBuff === "function", "missing weapon binding");
        if (!w.first || w.first.handle !== handle || w.first.other !== other?.target || w.first.actor !== source.actor || w.first.key !== source.key) {
            w.first = { handle, other: other?.target, actor: source.actor, key: source.key };
            return;
        }
        const empty = UE.NewArray(UE.NiagaraComponent);
        requireWeapon(empty.Num() === 0, "particle array not empty");
        const modifiers = source.modifiers || makeModifiers(effect);
        diagnose("weapon-" + effect.name);
        w.attempted = true;
        weaponLog(effect, "add blade=" + blade + " source=" + (source.actor
            ? activeBladeId(other.weapon) + " key=" + source.key
            : effect === weaponFire ? "FireDamage x0.3" : effect === weaponBleed ? "BleedAccumulation x" + effect.value : "constructed x0.5")
            + " class=" + target.GetClass().GetName() + " path=" + field(() => KSL.GetPathName(target)));
        const id = target.AddWeaponBuffWithNiagaraComponents(empty, modifiers, LONG_SECONDS);
        weaponLog(effect, "returned id=" + id);
        requireWeapon(Number.isInteger(id) && id > 0 && id <= 2147483647 && !before.some(b => b.key === id), "invalid or reused key");
        const confirmed = sourceBlade(effect, w, true);
        requireWeapon(confirmed?.target === other?.target && confirmed?.partner === other?.partner, "source changed");
        const after = weaponBuffs(target);
        const added = after.find(b => b.key === id);
        requireWeapon(added && matchesRows(effect, added.rows) && added.particles === 0, "unverified new buff");
        requireWeapon(JSON.stringify(after.filter(b => b !== added)) === JSON.stringify(before)
            && groupEvidence(partner, confirmed) === origin, "other buffs changed");
        effect.owned = { pawn, asc, blade, target, partner, donor: source.actor, id, added: JSON.stringify(added), start: now };
        state[effect.close] = reason => reviewWeaponBuff(effect, reason);
        state.vfx.recheck = true;
        weaponLog(effect, "active blade=" + blade + " id=" + id
            + (effect === weaponBleed ? " ironBuff=" + sampleTag(asc, "Iron.Buff") + " bloodSaw=" + sampleTag(asc, "JigSaw.BloodSaw") : ""));
    }
    catch (e) {
        w.first = undefined;
        if (w.attempted)
            weaponLog(effect, "unconfirmed add " + e);
        else
            diagnose("weapon-" + effect.name, String(e));
    }
}

function forgetWeaponBuff(effect, message, allowRecovery) {
    const text = "blade=" + effect.owned.blade + " id=" + effect.owned.id + " " + message;
    // A read gap voids ownership. Only a new confirmed absence can authorize a fresh add.
    if (allowRecovery && effect.window && !effect.window.recovered) {
        effect.window.retired = effect.owned.id;
        effect.window.recovered = true;
        effect.window.attempted = false;
        effect.window.first = undefined;
        effect.window.identity = undefined;
    }
    effect.owned = state[effect.close] = undefined;
    weaponLog(effect, text);
    return "reload previousRun=" + run + " " + text;
}

function reviewWeaponBuff(effect, reason) {
    const owned = effect.owned;
    const { target, partner, id } = owned;
    try {
        const other = sourceBlade(effect, owned);
        const buffs = weaponBuffs(target);
        const current = buffs.find(b => b.key === id);
        if (!current)
            return forgetWeaponBuff(effect, "gone", !reason);
        requireWeapon(JSON.stringify(current) === owned.added && !buffs.some(b => b !== current && hasWeaponEffect(effect, b)),
            "key changed or ambiguous modifier");
        if (!reason && partner && weaponBuffs(partner).some(b => hasWeaponEffect(effect, b)))
            reason = "partner-native";
        if (!reason)
            return;
        const origin = groupEvidence(partner, other);
        weaponLog(effect, "remove id=" + id + " reason=" + reason);
        target.RemoveWeaponBuff(id, false);
        const confirmed = sourceBlade(effect, owned);
        requireWeapon(confirmed?.target === other?.target && confirmed?.partner === other?.partner, "source changed");
        requireWeapon(JSON.stringify(weaponBuffs(target)) === JSON.stringify(buffs.filter(b => b !== current))
            && groupEvidence(partner, confirmed) === origin, "unexpected removal result");
        if (reason === "partner-native")
            effect.window = undefined;
        return forgetWeaponBuff(effect, "removed only target");
    }
    catch (e) { return forgetWeaponBuff(effect, "unconfirmed " + e, !reason); }
}

// An early return only confirms recovery up to the last stage that actually ran.
const stages = ["settings", "game", "player", "asc", "cleanup-old-asc", "cleanup-old-player",
    "cleanup-effects", "cleanup-particles", "pawn", "apis", "weapon", "sync", "enemies"];
let failedStage;

function tick() {
    ticks++;
    const check = { stage: "settings", player: "skipped", asc: "skipped", blade: "skipped", enemies: "skipped" };
    let stage;
    try {
        stage = checkPlayer(check);
        if (failedStage && stages.indexOf(check.stage) >= stages.indexOf(failedStage)) {
            diagnose("tick");
            failedStage = undefined;
        }
    } catch (e) {
        failedStage = check.stage;
        stage = "exception-" + check.stage;
        diagnose("tick", check.stage + " " + e);
    }
    if (stage !== "running") {
        if (state.pawnRef && ["no-game", "no-player", "no-asc"].includes(stage))
            syncParticles(undefined, undefined, undefined, undefined);
        audit = undefined;
        for (const effect of weaponEffects) {
            effect.window = undefined;
            if (effect.owned)
                forgetWeaponBuff(effect, "interrupted stage=" + stage);
        }
    }
    const now = Date.now();
    const status = "stage=" + stage + " on=" + flag(on) + " frost=" + flag(frost)
        + " elec=" + flag(elec) + " chaos=" + flag(chaos) + " fire=" + flag(fire) + " bleed=" + flag(bleed) + " settings=" + settingsResult
        + " player=" + check.player + " asc=" + check.asc + " blade=" + check.blade + " enemies=" + check.enemies;
    if (status !== lastCheck || Math.abs(now - lastCheckAt) >= 30000) {
        log("CHECK time=" + now + " ticks=" + ticks + " " + status);
        lastCheck = status;
        lastCheckAt = now;
    }
}

// The loader can unload this script after stop returns. Retry cleanup here without restarting gameplay.
function stopAll(why) {
    for (const effect of weaponEffects) {
        if (effect.owned)
            reviewWeaponBuff(effect, "stop");
        effect.window = undefined;
    }
    switchingFrom = audit = undefined;
    if (state.timer)
        clearInterval(state.timer);
    state.timer = undefined;
    log("stopped (" + why + "): poll off");
    const pawn = state.pawnRef, asc = state.ascRef;
    if (!pawn || !asc) {
        log("stop: no player seen yet, nothing to take off");
        return;
    }
    for (let attempt = 1; attempt <= 3; attempt++) {
        try {
            if (releasePlayer())
                return;
        }
        catch (e) { log("stop: cleanup threw: " + e); }
    }
    const left = Object.keys(state.owned).filter(key => state.owned[key] !== undefined);
    if (state.chaosTag || state.iceTag)
        left.push("looseTag");
    left.push(...Object.keys(state.particles));
    log("stop: cleanup incomplete after 3 attempts: " + (left.join(", ") || "unknown"));
}

exports.stop = function () { stopAll("stop export"); };

if (previousThunder)
    weaponLog(weaponThunder, previousThunder);
if (previousFire)
    weaponLog(weaponFire, previousFire);
if (previousBleed)
    weaponLog(weaponBleed, previousBleed);
readSettings();
state.timer = setInterval(tick, TICK_MS);
log("started, ElementStatus=" + flag(on) + ", fire=" + flag(fire) + ", frost=" + flag(frost) + " elec=" + flag(elec) + " chaos=" + flag(chaos) + " bleed=" + flag(bleed));

(globalThis.PBZModsMenu ||= []).push({
    id: "ChiRenElementStatus", file: FILE,
    title: { en: "Weapon Element Status", "zh-Hans": "武器元素状态", "zh-Hant": "武器元素狀態" },
    settings: [
        {
            key: "ElementStatus", type: "toggle", default: true, missing: false,
            label: { en: "Element status", "zh-Hans": "元素状态总开关", "zh-Hant": "元素狀態總開關" },
            help: { en: "Controls this mod’s elements and visuals for sword-type weapons and the Crescent Blade. The game determines hits.",
                "zh-Hans": "控制本模组为剑形主武器和偃月刀添加的全部元素和外观。命中由游戏判定。",
                "zh-Hant": "控制本模組為劍形主武器和偃月刀添加的全部元素和外觀。命中由遊戲判定。" }
        },
        {
            key: "Frost", type: "toggle", default: true, missing: true,
            label: { en: "Frost", "zh-Hans": "冰", "zh-Hant": "冰" },
            help: { en: "The Chaos frost buff adds 0.5 x element to frost buildup. The game freezes the enemy at full buildup.",
                "zh-Hans": "混沌的冰效果额外增加 0.5 倍元素值的冰冻累积，满条后由游戏触发冰冻。",
                "zh-Hant": "混沌的冰效果額外增加 0.5 倍元素值的冰凍累積，滿條後由遊戲觸發冰凍。" }
        },
        {
            key: "Electrified", type: "toggle", default: true, missing: true,
            label: { en: "Lightning", "zh-Hans": "雷", "zh-Hant": "雷" },
            help: { en: "Uses MengHua’s lightning or a weapon buff. Adds 0.5 × element to lightning damage and shock buildup. The game triggers shock.",
                "zh-Hans": "用梦华雷或武器增益，按元素值的 0.5 倍增加雷伤和感电累积。满条后由游戏触发感电。",
                "zh-Hant": "用夢華雷或武器增益，按元素值的 0.5 倍增加雷傷和感電累積。滿條後由遊戲觸發感電。" }
        },
        {
            key: "Chaos", type: "toggle", default: true, missing: true,
            label: { en: "Chaos fire", "zh-Hans": "混沌火", "zh-Hant": "混沌火" },
            help: { en: "Chaos Blade's fire buff adds 0.1 x element as chaos damage. The game controls any further effects. Adds a fiery look along the blade.",
                "zh-Hans": "刺骨混沌的火效果按元素值的 0.1 倍增加混沌伤害。后续效果由游戏判定。沿刀刃添加混沌火外观。",
                "zh-Hant": "刺骨混沌的火效果按元素值的 0.1 倍增加混沌傷害。後續效果由遊戲判定。沿刀刃添加混沌火外觀。" }
        },
        {
            key: "Fire", type: "toggle", default: true, missing: true,
            label: { en: "Fire", "zh-Hans": "普通火", "zh-Hant": "普通火" },
            help: { en: "Keeps ChiRen’s fire state active. Other weapons get a silent flame and 0.3 × element as fire damage. The game handles ignition.",
                "zh-Hans": "保持炽刃的原版火焰状态。其他武器附带静音火焰，尝试增加 0.3 倍元素值的火伤。点燃由游戏判定。",
                "zh-Hant": "保持熾刃的原版火焰狀態。其他武器附帶靜音火焰，嘗試增加 0.3 倍元素值的火傷。點燃由遊戲判定。" }
        },
        {
            key: "Bleed", type: "toggle", default: true, missing: true,
            label: { en: "Bleed", "zh-Hans": "流血", "zh-Hant": "流血" },
            help: { en: "Adds extra bleed buildup from element with every enabled weapon. The game handles bleed damage. No blade look.",
                "zh-Hans": "每把启用的武器按元素值额外增加流血累积。流血伤害由游戏判定。没有刀身外观。",
                "zh-Hant": "每把啟用的武器按元素值額外增加流血累積。流血傷害由遊戲判定。沒有刀身外觀。" }
        },
        ...mainWeapons.map(({ id, key, label }) => ({
            key, label, type: "toggle", default: true, missing: true,
            help: {
                en: "Controls this mod’s elements and visuals for this weapon."
                    + (id === "LuanYing" ? " Shared with TIANMIAO · WILD ORIOLE." : ""),
                "zh-Hans": "控制本模组为这把武器添加的全部元素和外观。"
                    + (id === "LuanYing" ? "与天邈·乱莺共用开关。" : ""),
                "zh-Hant": "控制本模組為這把武器添加的全部元素和外觀。"
                    + (id === "LuanYing" ? "與天邈·亂鶯共用開關。" : "")
            }
        }))
    ],
    onChange: () => { readAt = -Infinity; }
});
