"use strict";
// ChiRen / BaiYing. Only player-side buffs change combat. Enemy state is sampled for diagnostics.
const UE = require("ue"), puerts = require("puerts");
const KSL = UE.KismetSystemLibrary;
const gameInstance = puerts.argv && puerts.argv.getByName ? puerts.argv.getByName("GameInstance") : undefined;

const FILE = "ChiRenElementStatus.txt"; // in ProjectPBZ/Content/Paks/~mods
const LOG_FILE = "ChiRenElementStatus-log.txt"; // in ProjectPBZ/Saved
const READ_MS = 2000, TICK_MS = 500, LOG_MAX = 400, LOG_SLOTS = 32;
const CHIREN = "Weapon.Type.LongBlade.ChiRen";
const BAIYING = "Weapon.Type.BaiYing";
const CHAOS_FIRE_TAG = "CharacterState.AbilityState.ChaosBlade.Fire";
const FROST_ATTR = "Frost_Accumulation", ELEC_ATTR = "Electrified_Accumulation";
const SHOCK_TAG = "CharacterState.StatusInfliction.Electrified";
const FROZEN_TAG = "CharacterState.StatusInfliction.Frost.Effect";
const FROST_MOB = "/PBZCombatAsset/Prototypes/GameplayEffects/Inflictions/GE_Frost_Mob.GE_Frost_Mob_C";
const FROST_RESIST = "/PBZCombatAsset/Prototypes/GameplayEffects/Inflictions/GE_Frost_Resistance_Mob.GE_Frost_Resistance_Mob_C";
const IGNITE_GE = "/PBZCombatAsset/Prototypes/GameplayEffects/Inflictions/GE_Ignite.GE_Ignite_C";
const IGNITE_DOT = "/PBZCombatAsset/Prototypes/GameplayEffects/Inflictions/GE_Ignite_Dot.GE_Ignite_Dot_C";
const CHAOS_GE = "/PBZCombatAsset/Prototypes/GameplayEffects/Inflictions/GE_Chaos.GE_Chaos_C";
const ELEC_MOB = "/PBZCombatAsset/Prototypes/GameplayEffects/Inflictions/GE_Electrified_Mob.GE_Electrified_Mob_C";
const ICE_FX = "/PBZCombatAsset/ActorData/Players/Hun/Weapon/BaiYing/GE_BaiYing_Buff.GE_BaiYing_Buff_C";
const THUNDER_FX = "/PBZCombatAsset/ActorData/Mobs/078_MengHua/GameplayEffects/GE_MengHua_WeaponBuff_Lightning.GE_MengHua_WeaponBuff_Lightning_C";
const CHAOS_FX = "/PBZCombatAsset/ActorData/Players/Hun/Weapon/ChaosBlade/GE_Chaos_FireBuff.GE_Chaos_FireBuff_C";
const CHIREN_FIRE = "/PBZCombatAsset/ActorData/Players/Hun/Abilities/ChiRen/GE_ChiRen_FireState.GE_ChiRen_FireState_C";
// the duration the game fills in itself is 15 s; this one is about 115 days, so the fire lasts while the blade is in hand
const SBC_FIRE = "SetByCaller.MainWeapon.ChiRen.FireStateDuration", LONG_SECONDS = 1e7;

const N = { ElementStatus: "On", Frost: "On", Electrified: "On", Chaos: "On", Fire: "On" };
const DEFAULT_TEXT = [
    "; ChiRen and BaiYing only. The game handles hits, buildup and damage.",
    "; Fire keeps ChiRen lit and adds a 0.3 x element fire modifier to BaiYing.",
    ...Object.keys(N).map(k => k + "=" + N[k]), ""].join("\r\n");

// a second load of this module replaces the first copy's timer instead of running beside it
const state = globalThis.__chiRenElementStatus = globalThis.__chiRenElementStatus || {};
if (state.timer)
    clearInterval(state.timer);
const previousThunder = state.closeThunder && state.closeThunder("reload");
const previousFire = state.closeWeaponFire && state.closeWeaponFire("reload");
state.timer = undefined;
state.blind = state.blind || {}; // keys whose copy went on but whose handle cannot be followed: never applied twice
state.kept = state.kept || {}; // keys whose copy landed with a handle that reads idle: a remove is sent, but whether it came off cannot be read
state.particles = state.particles || {};

let on = false, fire = true, frost = true, elec = true, chaos = true;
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
                + " igniteDot=" + sampleCount(asc, IGNITE_DOT) + " fire=" + flag(fire) + " chaosEnabled=" + flag(chaos)
                + (weaponFire.owned ? " fireKey=" + weaponFire.owned.id : "")
                + buffs
                + " frozenTag=" + sampleTag(asc, FROZEN_TAG) + " frozen=" + sampleCount(asc, FROST_MOB)
                + (weaponThunder.owned ? " thunderKey=" + weaponThunder.owned.id : "");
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

// which of the two blades is in hand, or undefined for any other weapon
function bladeOf(asc, check) {
    if (hasTag(asc, CHIREN, check))
        return "CHIREN";
    if (hasTag(asc, BAIYING, check))
        return "BAIYING";
    return undefined;
}

function notePawn(pawn, asc) {
    if (pawn !== state.pawnRef)
        buffProbes = {};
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
    state.chaosTagMine = false;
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

// Is the copy this mod applied still on the player? A buff that ran out (the ice is 5 s) is gone and gets put back.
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

function syncLayer(key, mesh, blade) {
    const parts = state.particles[key];
    if (parts && parts.every(p => oldObjectValid(p) && p.IsActive()))
        return;
    dropLayer(key);
    const [asset, disabled] = layers[key];
    const system = UE.NiagaraSystem.Load(VFX + asset + "." + asset.split("/").pop());
    if (!system) {
        say(key, "missing " + asset);
        return;
    }
    const length = blade === "CHIREN" ? 180.15 : 195.18;
    const offsets = key === "flame" ? [0] : [0.10, 0.35, 0.60, 0.85];
    const spawned = [];
    try {
        for (const at of offsets) {
            const part = UE.NiagaraFunctionLibrary.SpawnSystemAttached(system, mesh, "None",
                new UE.Vector(0, 0, length * at), new UE.Rotator(0, 0, 0),
                UE.EAttachLocation.KeepRelativeOffset, false, false, UE.ENCPoolMethod.None, false);
            if (!part)
                throw new Error("spawn failed");
            spawned.push(part);
            for (const emitter of disabled)
                part.SetEmitterEnable(emitter, false);
            // Keep a single motion trail near the middle of the blade.
            if (key === "frost" && at !== 0.60)
                part.SetEmitterEnable("FireDrak003", false);
            if (key === "flame")
                part.SetRelativeScale3D(new UE.Vector(1, 1, 1.08));
            if (key === "frost" && blade === "CHIREN")
                part.SetRelativeScale3D(new UE.Vector(1.3, 1.3, 1));
            part.Activate(true);
        }
    }
    catch (e) {
        for (const part of spawned)
            part.K2_DestroyComponent(part);
        throw e;
    }
    state.particles[key] = spawned;
    say(key, "on " + blade + " x" + spawned.length);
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
                const list = map.Get(key).Modifiers.Modifiers;
                const size = list.Num();
                if (!Number.isInteger(size) || size < 0) {
                    rows.push("?");
                    continue;
                }
                for (let j = 0; j < size; j++) {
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
        }
        return rows;
    }
    catch (e) { return undefined; }
}

const elements = {
    ice: [ICE_FX, ["FrostAccumulation"], 0.7],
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
    if (!h || state.blind[key] || (key === "chaos" && !hasTag(asc, CHAOS_FIRE_TAG)))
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
    const snapshot = { lightning: [] };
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
        let helper;
        try { helper = UE.WeaponBuffsHelper; } catch (e) { }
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
        + " frost=" + flag(frost) + " elec=" + flag(elec) + " chaos=" + flag(chaos) + " fire=" + flag(fire);
    const changed = state.vfx.modifierKey !== identity || state.vfx.buffApplied;
    const phase = auditPhase(identity);
    if (changed || state.vfx.recheck || phase) {
        const snapshot = weaponSnapshot(weapon.actor);
        const status = phase && modifierStatus(snapshot.rows);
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
            syncWeaponBuff(effect, pawn, blade, weapon.actor, identity.includes("?") ? undefined : identity);
}

function syncParticles(pawn, blade) {
    const wanted = { flame: fire && blade === "BAIYING", frost, lightning: elec, burning: chaos };
    let mesh;
    if (blade && Object.values(wanted).some(Boolean)) {
        let weapon;
        try {
            weapon = weaponMesh(pawn, blade);
            mesh = weapon && weapon.mesh;
            say("mesh", mesh ? "on " + blade : "waiting for " + blade);
        }
        catch (e) { say("mesh", "lookup failed: " + e); }
        noteWeapon(pawn, blade, weapon);
    }
    else {
        state.vfx.weapon = undefined;
        state.vfx.modifierKey = undefined;
    }
    for (const key in layers) {
        try {
            if (mesh !== state.mesh || !mesh || !wanted[key])
                dropLayer(key);
            if (mesh && wanted[key])
                syncLayer(key, mesh, blade);
        }
        catch (e) { say(key, "failed: " + e); }
    }
    state.mesh = mesh;
}

// Only the numerical Chaos buff needs this tag. Do not impersonate the ChaosBlade weapon.
function syncChaosTag(pawn, asc, want) {
    const have = hasTag(asc, CHAOS_FIRE_TAG);
    if (!have)
        state.chaosTagMine = false;
    try {
        if (want && !have) {
            UE.PBZAbilityBlueprintLibrary.AddLooseGameplayTag(pawn, tag(CHAOS_FIRE_TAG), false);
            state.chaosTagMine = true;
        }
        else if (!want && state.chaosTagMine) {
            UE.PBZAbilityBlueprintLibrary.RemoveLooseGameplayTag(pawn, tag(CHAOS_FIRE_TAG), false);
            state.chaosTagMine = false;
        }
    }
    catch (e) { say("chaosTag", "failed: " + e); }
    return hasTag(asc, CHAOS_FIRE_TAG);
}


function syncPlayer(pawn, asc, blade) {
    const wantChaos = !!blade && chaos;
    const ready = pawn && syncChaosTag(pawn, asc, wantChaos);
    syncGe(asc, "ice", ICE_FX, !!blade && frost);
    syncGe(asc, "thunder", THUNDER_FX, !!blade && elec);
    syncGe(asc, "chaos", CHAOS_FX, wantChaos && ready);
    syncFireGe(asc, fire && blade === "CHIREN");
    syncParticles(pawn, blade);
}

// Handles belong to the old ASC. Loose tag calls, unlike handle removal, resolve the actor's current ASC.
function releasePlayer(check = {}) {
    const pawn = state.pawnRef, asc = state.ascRef;
    check.stage = "cleanup-old-asc";
    if (!oldObjectValid(asc)) {
        check.stage = "cleanup-particles";
        syncParticles(undefined, undefined);
        return !Object.keys(state.particles).length;
    }
    check.stage = "cleanup-old-player";
    const attached = oldObjectValid(pawn) && UE.AbilitySystemBlueprintLibrary.GetAbilitySystemComponent(pawn) === asc;
    check.stage = "cleanup-effects";
    syncPlayer(attached ? pawn : undefined, asc, undefined);
    return !Object.values(state.owned).some(h => h !== undefined) && !(attached && state.chaosTagMine)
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
    log("ON fire=" + flag(fire) + " frost=" + flag(frost) + " elec=" + flag(elec) + " chaos=" + flag(chaos));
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
    const blade = bladeOf(asc, check);
    diagnose("weapon", check.tagError);
    check.blade = blade || (check.tagError ? "?" : "none");
    for (const effect of weaponEffects) {
        if (!on || !effect.enabled(blade) || !blade || check.tagError || blade !== state.blade)
            effect.window = undefined;
        if (effect.owned && check.tagError)
            forgetWeaponBuff(effect, "unconfirmed blade unreadable");
        if (effect.owned)
            reviewWeaponBuff(effect, !on ? "off" : blade !== effect.owned.blade ? "switch"
                : !effect.enabled(blade) ? effect.name + "-off" : undefined);
    }
    const options = [frost, elec, chaos].join();
    if (!on || !blade || check.tagError || settingsResult === "failed" || !(frost || elec || chaos))
        audit = undefined;
    else if (state.blade && blade !== state.blade)
        audit = { options, deadline: Date.now() + 12000 };
    else if (audit && audit.options !== options)
        audit = undefined;
    const bladeChanged = blade !== state.blade;
    if (on && bladeChanged) {
        state.blade = blade;
        log("BLADE " + (blade || "none: nothing happens until you hold the ChiRen or the BaiYing blade"));
    }
    if (on !== applied) {
        applied = on;
        if (on)
            startRun();
        else
            endRun();
    }
    check.stage = "sync";
    syncPlayer(pawn, asc, on ? blade : undefined);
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
const weaponFire = { name: "fire", close: "closeWeaponFire", enabled: blade => fire && blade === "BAIYING",
    targets: ["Damage.Attack.Target.FireDamage"], value: Math.fround(0.3) };
const weaponEffects = [weaponThunder, weaponFire];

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

function sourceBlade(effect, { pawn, target, blade, asc }, adding) {
    requireWeapon(KSL.IsValid(gameInstance) && KSL.IsValid(pawn) && KSL.IsValid(asc)
        && UE.GameplayStatics.GetPlayerCharacter(gameInstance, 0) === pawn
        && UE.AbilitySystemBlueprintLibrary.GetAbilitySystemComponent(pawn) === asc, "player changed");
    if (adding)
        requireWeapon(asc.HasMatchingGameplayTag(tag(BAIYING)) === (blade === "BAIYING")
            && asc.HasMatchingGameplayTag(tag(CHIREN)) === (blade === "CHIREN"), "blade changed");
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
    if (effect === weaponFire) {
        const count = main.Num();
        requireWeapon(Number.isInteger(count) && count > 0, "invalid main weapons");
        let found = 0;
        for (let i = 0; i < count; i++) {
            const actors = main.Get(i).WeaponActors;
            const n = actors.Num();
            requireWeapon(Number.isInteger(n) && n >= 0, "invalid weapon actors");
            for (let j = 0; j < n; j++)
                if (actors.Get(j) === target) {
                    requireWeapon(n === 1, "ambiguous BaiYing");
                    found++;
                }
        }
        requireWeapon(found === 1 && KSL.IsValid(target) && target.Slot.TagName === "Weapon.Slot.Main"
            && weaponClasses.BAIYING.endsWith("." + target.GetClass().GetName())
            && (leadsToPawn(target, pawn, "GetAttachParentActor") || leadsToPawn(target, pawn, "GetOwner")), "invalid BaiYing");
        return;
    }
    requireWeapon(main && main.Num() === 2, "expected two main weapons");
    const pair = {};
    for (let i = 0; i < 2; i++) {
        const actors = main.Get(i).WeaponActors;
        requireWeapon(actors.Num() === 1, "ambiguous weapon actors");
        const actor = actors.Get(0);
        requireWeapon(actor && KSL.IsValid(actor) && (leadsToPawn(actor, pawn, "GetAttachParentActor")
            || leadsToPawn(actor, pawn, "GetOwner")), "invalid or foreign actor");
        const name = actor.GetClass().GetName();
        const key = Object.keys(weaponClasses).find(k => weaponClasses[k].endsWith("." + name));
        requireWeapon(key && !pair[key] && actor.Slot.TagName === "Weapon.Slot.Main", "unexpected weapon");
        pair[key] = actor;
    }
    requireWeapon(pair[blade] === target, "selected weapon changed");
    return pair[blade === "CHIREN" ? "BAIYING" : "CHIREN"];
}

function matchesRows(effect, rows) {
    return rows.length === effect.targets.length && effect.targets.every(target => rows.some(([attack, origin, type, value, handle]) =>
        attack === target && origin === "Damage.Attack.Target.ElementDamage" && type === 2 && value === effect.value && handle === 0));
}

function fireModifiers() {
    const row = new UE.AttackDataModifier();
    row.Handle = 0;
    row.AttackTag = tag(weaponFire.targets[0]);
    row.OriginAttackTag = tag("Damage.Attack.Target.ElementDamage");
    row.ModifyType = 2;
    row.Value = weaponFire.value;
    const modifiers = new UE.AttackDataModifiers();
    modifiers.Modifiers.Add(row);
    requireWeapon(matchesRows(weaponFire, weaponRows(modifiers)), "invalid fire modifier");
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
        if (source && rows.some(row => weaponThunder.targets.includes(row[0]))) {
            requireWeapon(!source.modifiers && matchesRows(weaponThunder, rows), "ambiguous thunder source");
            source.modifiers = modifiers;
            source.key = key;
        }
    });
    return buffs.sort((a, b) => a.key - b.key);
}

function hasWeaponEffect(effect, buff) {
    return buff.rows.some(row => effect.targets.includes(row[0]));
}

function syncWeaponBuff(effect, pawn, blade, target, identity) {
    const asc = state.ascRef;
    const now = Date.now();
    if (!effect.window || effect.window.target !== target || effect.window.asc !== asc || effect.window.pawn !== pawn)
        effect.window = { pawn, asc, target, blade, identity, since: now };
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
        requireWeapon(!thunder || handle, "unverified player thunder");
        requireWeapon(UE.NiagaraComponent, "missing particle array binding");
        const other = sourceBlade(effect, w, true);
        const before = weaponBuffs(target);
        if (before.some(b => b.key === w.retired || hasWeaponEffect(effect, b))) {
            w.first = undefined;
            return;
        }
        const source = {};
        const origin = other && weaponBuffs(other, source);
        requireWeapon(!thunder || source.modifiers, "no pure thunder source");
        requireWeapon(typeof target.AddWeaponBuffWithNiagaraComponents === "function"
            && typeof target.RemoveWeaponBuff === "function", "missing weapon binding");
        if (!w.first || w.first.handle !== handle || w.first.other !== other || w.first.key !== source.key) {
            w.first = { handle, other, key: source.key };
            return;
        }
        const empty = UE.NewArray(UE.NiagaraComponent);
        requireWeapon(empty.Num() === 0, "particle array not empty");
        if (!thunder)
            source.modifiers = fireModifiers();
        diagnose("weapon-" + effect.name);
        w.attempted = true;
        weaponLog(effect, "add blade=" + blade + " source=" + (thunder
            ? (blade === "CHIREN" ? "BAIYING" : "CHIREN") + " key=" + source.key : "FireDamage x0.3"));
        const id = target.AddWeaponBuffWithNiagaraComponents(empty, source.modifiers, LONG_SECONDS);
        weaponLog(effect, "returned id=" + id);
        requireWeapon(Number.isInteger(id) && id > 0 && id <= 2147483647 && !before.some(b => b.key === id), "invalid or reused key");
        requireWeapon(sourceBlade(effect, w, true) === other, "source changed");
        const after = weaponBuffs(target);
        const added = after.find(b => b.key === id);
        requireWeapon(added && matchesRows(effect, added.rows) && added.particles === 0, "unverified new buff");
        requireWeapon(JSON.stringify(after.filter(b => b !== added)) === JSON.stringify(before)
            && (!other || JSON.stringify(weaponBuffs(other)) === JSON.stringify(origin)), "other buffs changed");
        effect.owned = { pawn, asc, blade, target, other, id, added: JSON.stringify(added), start: now };
        state[effect.close] = reason => reviewWeaponBuff(effect, reason);
        state.vfx.recheck = true;
        weaponLog(effect, "active blade=" + blade + " id=" + id);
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
    const { target, other, id } = owned;
    try {
        requireWeapon(sourceBlade(effect, owned) === other, "source changed");
        const buffs = weaponBuffs(target);
        const current = buffs.find(b => b.key === id);
        if (!current)
            return forgetWeaponBuff(effect, "gone", !reason);
        requireWeapon(JSON.stringify(current) === owned.added && !buffs.some(b => b !== current && hasWeaponEffect(effect, b)),
            "key changed or ambiguous modifier");
        if (!reason)
            return;
        const origin = other && JSON.stringify(weaponBuffs(other));
        weaponLog(effect, "remove id=" + id + " reason=" + reason);
        target.RemoveWeaponBuff(id, false);
        requireWeapon(sourceBlade(effect, owned) === other, "source changed");
        requireWeapon(JSON.stringify(weaponBuffs(target)) === JSON.stringify(buffs.filter(b => b !== current))
            && (!other || JSON.stringify(weaponBuffs(other)) === origin), "unexpected removal result");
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
        audit = undefined;
        for (const effect of weaponEffects) {
            effect.window = undefined;
            if (effect.owned)
                forgetWeaponBuff(effect, "interrupted stage=" + stage);
        }
    }
    const now = Date.now();
    const status = "stage=" + stage + " on=" + flag(on) + " frost=" + flag(frost)
        + " elec=" + flag(elec) + " chaos=" + flag(chaos) + " fire=" + flag(fire) + " settings=" + settingsResult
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
    audit = undefined;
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
    if (state.chaosTagMine)
        left.push("chaosTag");
    left.push(...Object.keys(state.particles));
    log("stop: cleanup incomplete after 3 attempts: " + (left.join(", ") || "unknown"));
}

exports.stop = function () { stopAll("stop export"); };

if (previousThunder)
    weaponLog(weaponThunder, previousThunder);
if (previousFire)
    weaponLog(weaponFire, previousFire);
readSettings();
state.timer = setInterval(tick, TICK_MS);
log("started, ElementStatus=" + flag(on) + ", fire=" + flag(fire) + ", frost=" + flag(frost) + " elec=" + flag(elec) + " chaos=" + flag(chaos));

(globalThis.PBZModsMenu ||= []).push({
    id: "ChiRenElementStatus", file: FILE,
    title: { en: "ChiRen Element Status", "zh-Hans": "炽刃元素状态", "zh-Hant": "熾刃元素狀態" },
    settings: [
        {
            key: "ElementStatus", type: "toggle", default: true, missing: false,
            label: { en: "Element status", "zh-Hans": "元素状态总开关", "zh-Hant": "元素狀態總開關" },
            help: { en: "Master switch for the ChiRen and the BaiYing. The game decides which enemies you hit.",
                "zh-Hans": "只对炽刃和白影生效。由游戏判定命中。",
                "zh-Hant": "只對熾刃和白影生效。由遊戲判定命中。" }
        },
        {
            key: "Frost", type: "toggle", default: true, missing: true,
            label: { en: "Frost", "zh-Hans": "冰", "zh-Hant": "冰" },
            help: { en: "BaiYing's ice buff adds 0.7 x element to frost buildup. The game freezes the enemy at full buildup.",
                "zh-Hans": "白影的冰效果额外增加 0.7 倍元素值的冰冻累积，满条后由游戏触发冰冻。",
                "zh-Hant": "白影的冰效果額外增加 0.7 倍元素值的冰凍累積，滿條後由遊戲觸發冰凍。" }
        },
        {
            key: "Electrified", type: "toggle", default: true, missing: true,
            label: { en: "Lightning", "zh-Hans": "雷", "zh-Hant": "雷" },
            help: { en: "MengHua's buff adds 0.5 x element to both lightning damage and shock buildup. The game shocks at full buildup.",
                "zh-Hans": "梦华的雷效果按元素值的 0.5 倍增加雷伤和感电累积。满条后由游戏触发感电。",
                "zh-Hant": "夢華的雷效果按元素值的 0.5 倍增加雷傷和感電累積。滿條後由遊戲觸發感電。" }
        },
        {
            key: "Chaos", type: "toggle", default: true, missing: true,
            label: { en: "Chaos fire", "zh-Hans": "混沌火", "zh-Hant": "混沌火" },
            help: { en: "Chaos Blade's fire buff adds 0.1 x element as chaos damage. The game controls any further effects. Includes the blade's fiery look.",
                "zh-Hans": "刺骨混沌的火效果按元素值的 0.1 倍增加混沌伤害。后续效果由游戏判定。刀身附带混沌火外观。",
                "zh-Hant": "刺骨混沌的火效果按元素值的 0.1 倍增加混沌傷害。後續效果由遊戲判定。刀身附帶混沌火外觀。" }
        },
        {
            key: "Fire", type: "toggle", default: true, missing: true,
            label: { en: "Fire", "zh-Hans": "普通火", "zh-Hant": "普通火" },
            help: { en: "Keeps ChiRen’s fire state active. Adds a silent flame to BaiYing and requests 0.3 × element as fire damage. The game handles ignition.",
                "zh-Hans": "保持炽刃的原版火焰状态。白影附带静音火焰，尝试增加 0.3 倍元素值的火伤。点燃由游戏判定。",
                "zh-Hant": "保持熾刃的原版火焰狀態。白影附帶靜音火焰，嘗試增加 0.3 倍元素值的火傷。點燃由遊戲判定。" }
        }
    ],
    onChange: () => { readAt = -Infinity; }
});
