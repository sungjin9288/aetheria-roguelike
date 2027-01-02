// 축복 하나씩의 값을 레벨대마다 잰다(FOREST_SLICE_SPEC §12) — 같은 실제 캐릭터가 같은 길을, 제단마다 정한 축복 하나만 바꿔 오른다.
//
//   node --import tsx scripts/naturalPlay/sliceBlessings.mjs --snapshots snap.json [--ids rout,flow] [--per 36] [--climbs 3] [--policy read]
//     [--workers 5] [--out table.json]
//
// 표는 축복 없음과의 짝 비교(같은 지역 · 같은 캐릭터)다. 싸움당 잃은 생명 · 싸움당 턴은 낮을수록, 완등은 높을수록 낫다. '지배'는 표 안의 다른 축복을
// 지배하는가(세 값 가운데 유의하게 나쁜 것이 없고 나은 것이 하나 이상)다.
import fs from 'node:fs';

import { CLIMB_BLESSING_IDS } from '../../src/data/climbBlessings.ts';
import { comparePaired, dominates, runParallel, summarizeRuns } from './slice.mjs';

const args = process.argv.slice(2);
const flag = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const { snapshots } = JSON.parse(fs.readFileSync(flag('--snapshots'), 'utf8'));
const ids = flag('--ids', CLIMB_BLESSING_IDS.join(',')).split(',');
const policy = flag('--policy', 'read');
const climbs = Number(flag('--climbs', '3'));
const per = Number(flag('--per', '36'));
/** 지역과 캐릭터 레벨 — 레벨대마다 하나(`sliceBuilds.mjs`와 같다). */
const PLACES = [['고요한 숲', 1], ['서쪽 평원', 3], ['고대 하수도', 10], ['몰락한 전초기지', 18], ['고대 마법 탑', 25], ['암흑 성', 35], ['지하 미궁', 44]];

const pick = (level) => snapshots.filter((one) => one.level === level).sort((a, b) => a.seed - b.seed || a.path.localeCompare(b.path)).slice(0, per);
const cells = PLACES.flatMap(([region, level], at) => pick(level).flatMap(({ player }, index) => (
    ['none', ...ids].map((blessing) => ({ region, policy, level, climbs, blessing, seed: at * 1000 + 5000 + index, player }))
)));
const { runs, source } = await runParallel(cells, Math.max(1, Math.min(6, Number(flag('--workers', '5')))));
console.log(`축복 ${ids.length} · ${policy} · 지역 ${PLACES.length} · 캐릭터 ${per} × 등반 ${climbs} · 소스 ${source.slice(0, 12)}`);

const of = (blessing) => runs.filter((run) => run.blessing === blessing).sort((a, b) => a.seed - b.seed);
const base = of('none');
const signed = (one) => `${one.diff > 0 ? '+' : ''}${one.diff} (${one.z})`;
const summary = summarizeRuns(base);
console.log(`없음           생명 ${summary.lossPerFight} 턴 ${summary.turnsMean} 완등 ${summary.completed}`);
const rows = ids.map((id) => {
    const own = of(id);
    const paired = Object.fromEntries(['lossPerFight', 'turnsPerFight', 'completedRate'].map((metric) => [metric, comparePaired(own, base, metric)]));
    const byPlace = PLACES.map(([region]) => comparePaired(own.filter((run) => run.region === region), base.filter((run) => run.region === region), 'lossPerFight'));
    const beats = ids.filter((other) => other !== id && dominates(own, of(other)));
    console.log(`${id.padEnd(13)} 생명 ${signed(paired.lossPerFight)} · 턴 ${signed(paired.turnsPerFight)} · 완등 ${signed(paired.completedRate)} | 지역마다 ${byPlace.map(signed).join(' · ')} | 지배 ${beats.length}/${ids.length - 1}: ${beats.join(',') || '-'}`);
    return { id, paired, byPlace, dominates: beats };
});
if (args.includes('--out')) fs.writeFileSync(flag('--out'), `${JSON.stringify({ policy, climbs, per, source, places: PLACES, none: summary, rows })}\n`);
process.exit(0);
