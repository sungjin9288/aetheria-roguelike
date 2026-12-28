// 레벨별 실제 캐릭터 — 자연 플레이 한 회차를 돌리며 정한 레벨에 처음 닿은 순간의 플레이어를 뽑는다(FOREST_SLICE_SPEC §11 지역 측정의 입력).
//
//   node --import tsx scripts/naturalPlay/snapshots.mjs --out FILE [--seeds 1-3] [--paths knight,archmage,cleric,assassin] [--levels 1,3,5,...] [--workers 4]
//
// 장비 · 유물 · 도감 · 칭호 · 강화가 그 레벨에 실제로 가진 그대로다. 레벨을 숫자로만 올린 캐릭터는 Lv10 위에서 시작 장비를 든 허수아비라 지역의
// 난이도를 재지 못한다. 전투 · 사건 · 고르기가 없는 대기 순간만 뽑는다. 죽고 다시 오른 레벨은 뽑지 않는다(처음 닿은 순간 하나).
import fs from 'node:fs';
import path from 'node:path';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { GS } from '../../src/reducers/gameStates.ts';
import { digestSources, hashSourceFiles } from './sourceGuard.mjs';
import { DRIVER_VERSION, JOB_PATHS, runNaturalPlay } from './driver.mjs';

const isResting = (state) => state.gameState === GS.IDLE && !state.enemy && !state.pendingRelics && !state.postCombatResult && !state.currentEvent;

/** 한 판에서 레벨마다 하나 — `{ seed, path, level, player }`의 목록. */
export const collectSnapshots = async ({ seed, path: name, levels }) => {
    const wanted = [...levels].sort((a, b) => a - b);
    const taken = [];
    await runNaturalPlay({
        seed, jobPath: JOB_PATHS[name], runs: 1, economy: 'materials', bagRoom: 'tidy', field: 'all',
        onDispatch: (_before, _action, after) => {
            while (wanted.length > 0 && (after.player.level ?? 1) >= wanted[0] && isResting(after)) {
                taken.push({ seed, path: name, level: wanted.shift(), player: structuredClone(after.player) });
            }
        },
    });
    return taken;
};

const main = async () => {
    const args = process.argv.slice(2);
    const flag = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
    const [from, to = from] = flag('--seeds', '1-3').split('-').map(Number);
    const levels = flag('--levels', '1').split(',').map(Number);
    const cells = Array.from({ length: to - from + 1 }, (_value, index) => from + index)
        .flatMap((seed) => flag('--paths', 'knight,archmage,cleric,assassin').split(',').map((name) => ({ seed, path: name, levels })));
    const file = fileURLToPath(import.meta.url);
    const queue = [...cells];
    const results = [];
    const work = async () => {
        for (let cell; (cell = queue.shift());) {
            results.push(...await new Promise((resolve, reject) => {
                const child = fork(file, ['--shard'], { execArgv: ['--import', 'tsx'] });
                child.on('message', (message) => { resolve(message); child.disconnect(); });
                child.on('exit', (code) => { if (code) reject(new Error(`자식 프로세스가 ${code}로 끝났다`)); });
                child.send(cell);
            }));
        }
    };
    await Promise.all(Array.from({ length: Math.min(4, Number(flag('--workers', '4'))) }, work));
    results.sort((a, b) => a.level - b.level || a.seed - b.seed || a.path.localeCompare(b.path));
    const source = digestSources(hashSourceFiles(path.resolve(path.dirname(file), '../..')));
    fs.writeFileSync(flag('--out'), JSON.stringify({ driver: DRIVER_VERSION, source, snapshots: results }));
    const count = new Map();
    for (const { level } of results) count.set(level, (count.get(level) ?? 0) + 1);
    console.log(`${cells.length}판 · 스냅숏 ${results.length} · 레벨마다 ${[...count].map(([level, n]) => `${level}:${n}`).join(' ')}`);
};

// 다른 측정 도구가 이 파일을 불러 쓴다 — 자식 프로세스의 메시지도 자기 파일로 떴을 때만 받는다.
const isEntry = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry && process.argv[2] === '--shard' && process.send) process.once('message', async (cell) => process.send(await collectSnapshots(cell)));
else if (isEntry) await main();
