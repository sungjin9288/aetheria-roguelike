// 강화 갈래 · 유물 조합이 새 전투에서 하는 일을 잰다(BUILD_RULES_SPEC §5) — 같은 실제 캐릭터가 같은 길을 장비 · 유물 하나만 바꿔 오른다.
//
//   node --import tsx scripts/naturalPlay/sliceBuilds.mjs --snapshots snap.json --kind branch|combo [--regions A,B] [--only '셋째 박자,armor +6'] [--per 24] [--climbs 2]
//     [--policy read] [--workers 5] [--out table.json]
//
// - branch: 그 칸의 장비를 갈래 단계(+3 · +6)로 맞추고 `없음` · 수치 갈래 · 규칙 갈래를 견준다. 그 칸이 빈 캐릭터는 뺀다.
// - combo: 유물을 그 조합의 두 조각만 남기고 `조각만`(이름을 바꿔 조합이 켜지지 않는다) · `조합`을 견준다. 조각의 효과는 양쪽이 같다.
// 표는 `없음` · `조각만`과의 짝 비교(같은 지역 · 같은 캐릭터)다. 싸움당 잃은 생명 · 싸움당 턴은 낮을수록, 완등은 높을수록 낫다.
import fs from 'node:fs';

import { BALANCE } from '../../src/data/constants.ts';
import { DB } from '../../src/data/db.ts';
import { ENHANCE_BRANCHES } from '../../src/data/enhanceBranches.ts';
import { RELICS, RELIC_SYNERGIES } from '../../src/data/relics.ts';
import { BEHAVIOR_COMBO_EFFECTS } from '../../src/systems/relicBehaviorCombos.ts';
import { getEnhanceBranchKind } from '../../src/utils/enhanceBranch.ts';
import { canEquip } from '../../src/utils/equipmentValidation.ts';
import { comparePaired, dominates, runParallel, summarizeRuns } from './slice.mjs';

const args = process.argv.slice(2);
const flag = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const { snapshots } = JSON.parse(fs.readFileSync(flag('--snapshots'), 'utf8'));
const kind = flag('--kind', 'branch');
const policies = flag('--policy', 'read').split(',');
const climbs = Number(flag('--climbs', '2'));
const per = Number(flag('--per', '24'));
/** 지역과 캐릭터 레벨 — 레벨대마다 하나. */
const PLACES = [['서쪽 평원', 3], ['고대 하수도', 10], ['몰락한 전초기지', 18], ['고대 마법 탑', 25], ['암흑 성', 35], ['지하 미궁', 44]];
const wanted = flag('--regions', '')?.split(',').filter(Boolean);
const places = PLACES.filter(([region]) => wanted.length === 0 || wanted.includes(region));

const SLOT_OF = { weapon: 'weapon', armor: 'armor', offhand: 'offhand' };
/** 갈래 단계로 맞춘 장비 — 앞 단계의 갈래는 표의 첫 갈래로 고정한다. `id`가 없으면 그 단계의 갈래가 비어 있다. */
const withBranch = (player, slot, level, id) => {
    const firstOf = (at) => Object.keys(ENHANCE_BRANCHES).find((key) => ENHANCE_BRANCHES[key].kind === slot && ENHANCE_BRANCHES[key].level === at);
    const before = BALANCE.ENHANCE_BRANCH_LEVELS.filter((at) => at < level).map(firstOf);
    return { ...player, equip: { ...player.equip, [slot]: { ...player.equip[slot], enhance: level, enhanceBranches: [...before, ...(id ? [id] : [])] } } };
};
/** 스냅숏의 드라이버는 보조 장비(방패 · 마도서)를 쓰지 않는다 — 한 손 무기 캐릭터에게 그 레벨 · 직업이 쓸 수 있는 가장 좋은 것을 쥐여 준다. */
const withShield = (player) => {
    if ((player.equip?.weapon?.hands ?? 1) > 1) return player;
    const usable = DB.ITEMS.armors.filter((item) => item.type === 'shield' && canEquip(item, player, player.equip ?? {}).ok).sort((a, b) => (b.tier ?? 0) - (a.tier ?? 0) || (b.price ?? 0) - (a.price ?? 0));
    return usable.length > 0 ? { ...player, equip: { ...player.equip, offhand: { ...structuredClone(usable[0]), id: 'measure-offhand' } } } : player;
};
const relicOf = (name) => structuredClone(RELICS.find((relic) => relic.name === name));

const branchGroups = () => Object.keys(SLOT_OF).flatMap((slot) => BALANCE.ENHANCE_BRANCH_LEVELS.map((level) => ({
    name: `${slot} +${level}`,
    dress: slot === 'offhand' ? withShield : (player) => player,
    fits: (player) => getEnhanceBranchKind(player.equip?.[slot]) === slot,
    variants: [
        ['없음', (player) => withBranch(player, slot, level, null)],
        ...Object.keys(ENHANCE_BRANCHES).filter((id) => ENHANCE_BRANCHES[id].kind === slot && ENHANCE_BRANCHES[id].level === level)
            .map((id) => [ENHANCE_BRANCHES[id].rule ?? ENHANCE_BRANCHES[id].stat, (player) => withBranch(player, slot, level, id)]),
    ],
})));
const comboGroups = () => RELIC_SYNERGIES.filter((synergy) => BEHAVIOR_COMBO_EFFECTS.includes(synergy.bonus.effect)).map((synergy) => ({
    name: synergy.label,
    dress: (player) => player,
    fits: () => true,
    variants: [
        ['조각만', (player) => ({ ...player, relics: synergy.requires.map((name) => ({ ...relicOf(name), name: `${name} 조각` })) })],
        ['조합', (player) => ({ ...player, relics: synergy.requires.map(relicOf) })],
    ],
}));

const only = flag('--only', '');
const groups = (kind === 'combo' ? comboGroups() : branchGroups()).filter((group) => !only || only.split(',').includes(group.name));
const pick = (level) => snapshots.filter((one) => one.level === level).sort((a, b) => a.seed - b.seed || a.path.localeCompare(b.path)).slice(0, per);
const cells = groups.flatMap((group, at) => places.flatMap(([region, level]) => pick(level).flatMap(({ player }, index) => (
    group.fits(group.dress(player)) ? policies.flatMap((policy) => group.variants.map(([variant, dress]) => ({
        region, policy, level, climbs, blessing: 'random', seed: 5000 + index, player: dress(group.dress(player)), tag: `${at}|${variant}`,
    }))) : []
))));
const { runs, source } = await runParallel(cells, Math.max(1, Math.min(5, Number(flag('--workers', '5')))));
console.log(`${kind} · 지역 ${places.length} · 캐릭터 ${per} × 등반 ${climbs} · 셀 ${cells.length} · 소스 ${source.slice(0, 12)}`);

// 짝은 (지역, 캐릭터)다 — 지역마다 씨앗이 겹치므로 짝 번호를 지역까지 붙여 만든다.
const keyed = (list) => list.map((run) => ({ ...run, seed: places.findIndex(([region]) => region === run.region) * 1000 + run.seed })).sort((a, b) => a.seed - b.seed);
const rows = groups.flatMap((group, at) => policies.map((policy) => {
    const of = (variant) => keyed(runs.filter((run) => run.tag === `${at}|${variant}` && run.policy === policy));
    const [[base]] = group.variants;
    const reference = of(base);
    if (reference.length === 0) return { group: group.name, policy, n: 0, variants: [] };
    const variants = group.variants.map(([variant]) => {
        const own = of(variant);
        const summary = summarizeRuns(own);
        const versus = (other) => Object.fromEntries(['lossPerFight', 'turnsPerFight', 'completedRate'].map((metric) => [metric, comparePaired(own, other, metric)]));
        return {
            variant, summary, paired: variant === base ? null : versus(reference),
            dominates: group.variants.map(([other]) => other).filter((other) => other !== variant && dominates(own, of(other))),
        };
    });
    return { group: group.name, policy, n: reference.length, variants };
}));
for (const { group, policy, n, variants } of rows) {
    console.log(`\n${group} · ${policy} · n ${n}`);
    for (const { variant, summary, paired, dominates: beats } of variants) {
        const delta = paired ? Object.entries(paired).map(([metric, one]) => `${metric} ${one.diff > 0 ? '+' : ''}${one.diff} (z ${one.z})`).join(' · ') : '기준';
        console.log(`  ${variant.padEnd(14)} 생명 ${String(summary.lossPerFight).padStart(6)} 턴 ${String(summary.turnsMean).padStart(5)} 완등 ${summary.completed} 소모품 ${summary.perClimb.items} | ${delta} | 지배 ${beats.join(', ') || '-'}`);
    }
}
if (args.includes('--out')) fs.writeFileSync(flag('--out'), `${JSON.stringify({ kind, climbs, per, source, rows })}\n`);
process.exit(0);
