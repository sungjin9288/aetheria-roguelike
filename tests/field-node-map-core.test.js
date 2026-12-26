// 2026-12 노드 지도 규칙 코어(docs/design/overhaul-2026-12/NODE_MAP_RULES.md, 소유자 결정 "권고대로") — PR 1 계약.
// 게임 경로는 아직 이 코드를 읽지 않는다. 생성기 · 걷기는 순수 함수이고, 이 파일은 설계 §1 · §2 · §3 · §5 · §6의 불변식을
// 실제 지역 데이터 × 씨앗 × 성격 전수로 잡는다. 수치(층 수 · 조우 목표 · 폭)는 PR 2 측정으로 정하므로 여기서는 고정하지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';

import { BALANCE } from '../src/data/constants.ts';
import { MAPS } from '../src/data/maps.ts';
import {
    generateFieldNodeMap,
    getFieldNodeBandRows,
    getFieldNodeRows,
    getFieldNodeTargets,
    tallyFieldNodePaths,
} from '../src/systems/fieldNodeMapGen.ts';
import {
    canReachFieldNode,
    canStepToFieldNode,
    isFieldNodeKindVisible,
    planNodeAutoClimb,
    planNodeChestRoute,
    planNodeRouteTo,
    walkNodeAutoClimb,
} from '../src/systems/fieldNodeWalk.ts';
import { deriveSeed } from '../src/utils/seededRandom.ts';

const TRAITS = ['plain', 'elite', 'chest', 'event', 'quiet'];
const SEEDS = 6;

const sampleLayouts = (trait) => {
    const layouts = [];
    for (const loc of BALANCE.FIELD_MAP_REGIONS) {
        const map = MAPS[loc];
        for (let index = 0; index < SEEDS; index += 1) {
            const seed = deriveSeed(index, loc, 'node-map-contract');
            layouts.push(generateFieldNodeMap(loc, seed, map.level, map.exits ?? [], trait));
        }
    }
    return layouts;
};

const middleNodes = (layout) => layout.nodes.filter((node) => node.kind !== 'entrance' && node.kind !== 'summit');

test('[생성] 같은 입력이면 같은 지도이고, 게임 난수(Math.random)를 쓰지 않는다', () => {
    const original = Math.random;
    Math.random = () => { throw new Error('노드 지도 생성은 Math.random을 쓰지 않는다'); };
    try {
        const loc = BALANCE.FIELD_MAP_REGIONS[3];
        const map = MAPS[loc];
        const first = generateFieldNodeMap(loc, 1234, map.level, map.exits ?? []);
        // 캐시를 밀어내도록 다른 지도를 충분히 만든 뒤 다시 만든다
        for (let seed = 0; seed < 12; seed += 1) generateFieldNodeMap(loc, 9000 + seed, map.level, map.exits ?? []);
        const again = generateFieldNodeMap(loc, 1234, map.level, map.exits ?? []);
        assert.notEqual(first, again, '캐시 밖에서 다시 만든 지도여야 한다');
        assert.deepEqual(again, first);
        assert.notDeepEqual(generateFieldNodeMap(loc, 1235, map.level, map.exits ?? []).nodes, first.nodes, '씨앗이 다르면 지도가 다르다');
    } finally {
        Math.random = original;
    }
});

test('[모양] 입구 → 중간 층 → 꼭대기 마당, 층마다 2 ~ 3개 · 열 차이 1 이하 · 위로 1 ~ 2개 · 교차 없음 · 모두 들고 난다', () => {
    for (const trait of TRAITS) {
        for (const layout of sampleLayouts(trait)) {
            const { nodes, rows } = layout;
            assert.equal(nodes[layout.entrance].kind, 'entrance');
            assert.equal(nodes[layout.summit].kind, 'summit');
            assert.equal(layout.summit, nodes.length - 1);
            assert.equal(nodes[layout.summit].row, rows + 1);
            nodes.forEach((node, id) => assert.equal(node.id, id));
            const incoming = new Map();
            for (const node of nodes) for (const next of node.next) incoming.set(next, (incoming.get(next) ?? 0) + 1);
            for (let row = 1; row <= rows; row += 1) {
                const rowNodes = nodes.filter((node) => node.row === row);
                assert.ok(rowNodes.length >= 2 && rowNodes.length <= 3, `${layout.loc} ${row}층 노드 수 ${rowNodes.length}`);
                assert.deepEqual(rowNodes.map((node) => node.col), [...rowNodes.map((node) => node.col)].sort((a, b) => a - b));
                const links = [];
                for (const node of rowNodes) {
                    assert.ok(incoming.get(node.id) > 0, `${layout.loc} 노드 ${node.id}에 들어오는 길이 없다`);
                    assert.ok(node.next.length >= 1, `${layout.loc} 노드 ${node.id}에 나가는 길이 없다`);
                    if (row === rows) { assert.deepEqual(node.next, [layout.summit]); continue; }
                    assert.ok(node.next.length <= 2);
                    for (const next of node.next) {
                        assert.equal(nodes[next].row, row + 1);
                        assert.ok(Math.abs(nodes[next].col - node.col) <= 1, `${layout.loc} 열 차이 2 연결`);
                        links.push([node.col, nodes[next].col]);
                    }
                }
                for (const [a, b] of links) for (const [c, d] of links) {
                    assert.ok(!(a < c && b > d), `${layout.loc} ${row}층 연결선이 교차한다`);
                }
            }
            assert.deepEqual(nodes[layout.entrance].next, nodes.filter((node) => node.row === 1).map((node) => node.id));
            assert.ok(rows >= getFieldNodeBandRows(MAPS[layout.loc].level));
        }
    }
});

test('[경로 제약] 상자 최대 경로 = 목표 상자 수 · 모든 경로의 조우는 [E, E + Δ] · 1층 상자 없음 · 갈림이 의미 있다(§2)', () => {
    for (const trait of TRAITS) {
        let emergencies = 0;
        for (const layout of sampleLayouts(trait)) {
            const { targets } = layout;
            const tallies = tallyFieldNodePaths(layout.nodes);
            assert.equal(Math.max(...tallies.map((tally) => tally.chests)), targets.chests, `${trait} ${layout.loc} 상자 최대 경로`);
            for (const tally of tallies) {
                assert.ok(tally.encounters >= targets.encounterMin, `${trait} ${layout.loc} 조우 ${tally.encounters} < ${targets.encounterMin}`);
                assert.ok(tally.encounters <= targets.encounterMin + targets.encounterSpread, `${trait} ${layout.loc} 조우 상한 초과`);
            }
            assert.ok(tallies.length >= 2, `${trait} ${layout.loc} 모든 경로가 같은 묶음`);
            assert.ok(layout.nodes.filter((node) => node.row === 1).every((node) => node.kind !== 'chest'), '1층에는 상자가 없다');
            if (layout.emergency) { emergencies += 1; continue; }
            for (let row = 1; row <= layout.rows; row += 1) {
                const kinds = new Set(layout.nodes.filter((node) => node.row === row).map((node) => node.kind));
                assert.ok(kinds.size >= 2, `${trait} ${layout.loc} ${row}층 종류가 한 가지`);
            }
            const chests = layout.nodes.filter((node) => node.kind === 'chest');
            assert.deepEqual(chests.map((node) => node.chestId), chests.map((_, index) => index), '상자 번호는 0부터 차례다');
        }
        // 비상 지도는 시도가 모두 실패할 때뿐이다 — 표본의 2% 미만(측정: 2,160장 × 성격 넷에서 0 ~ 1%)
        assert.ok(emergencies < BALANCE.FIELD_MAP_REGIONS.length * SEEDS * 0.02, `${trait} 비상 지도 ${emergencies}장`);
    }
});

test('[성격] plain은 성격 없는 지도와 같고, 성격은 목표만 바꾼다 — 상자 성격은 상자 +2, 층이 모자라면 층을 늘린다(§5)', () => {
    for (const loc of BALANCE.FIELD_MAP_REGIONS.slice(0, 12)) {
        const map = MAPS[loc];
        const seed = deriveSeed(7, loc, 'node-map-trait');
        assert.deepEqual(generateFieldNodeMap(loc, seed, map.level, map.exits ?? []), generateFieldNodeMap(loc, seed, map.level, map.exits ?? [], 'plain'));
        const plain = getFieldNodeTargets(loc, seed, map.level, 'plain');
        const chest = getFieldNodeTargets(loc, seed, map.level, 'chest');
        assert.equal(chest.chests, plain.chests + 2);
        assert.ok(chest.encounterMin >= plain.encounterMin, '상자 성격은 조우 문턱이 낮아 조우가 줄지 않는다');
        assert.ok(getFieldNodeTargets(loc, seed, map.level, 'quiet').encounterMin <= plain.encounterMin);
        assert.equal(getFieldNodeRows(map.level, plain), getFieldNodeBandRows(map.level), '보통 지도는 구간 층 수 그대로다');
        const chestLayout = generateFieldNodeMap(loc, seed, map.level, map.exits ?? [], 'chest');
        assert.equal(chestLayout.rows, getFieldNodeRows(map.level, chest));
        assert.ok(chestLayout.rows >= chest.chests + chest.encounterMin);
        assert.deepEqual(generateFieldNodeMap(loc, seed, map.level, map.exits ?? [], 'elite').nodes,
            generateFieldNodeMap(loc, seed, map.level, map.exits ?? [], 'plain').nodes, '정예 성격은 배분을 바꾸지 않는다');
    }
});

test('[성격] 층 수가 같은 성격끼리는 모양(열 · 연결)이 같고 종류만 다르다', () => {
    // 기본 모양에서 종류 배정이 모두 실패하면 다음 모양 후보로 넘어가므로 다를 수 있다. 변형 C(2026-12 전환 — 상자 최대 경로의
    //   조우 상한)가 그 비율을 3% → 9 ~ 12%로 올렸다(8시드 × 45곳 실측, 성격별 88 ~ 91%). 배정 탐색을 늘리면 plain 지도까지 바뀌어
    //   전환 측정이 무효가 되므로 상수는 그대로 두고, 시드 하나가 아니라 4시드 × 성격 셋을 모아 잰다(시드 3 하나는 84%였다).
    let compared = 0;
    let same = 0;
    for (const trait of ['quiet', 'chest', 'event']) { // 정예는 배분을 바꾸지 않아 늘 같다(위 시험)
        for (let root = 1; root <= 4; root += 1) {
            for (const loc of BALANCE.FIELD_MAP_REGIONS) {
                const map = MAPS[loc];
                const seed = deriveSeed(root, loc, 'node-map-shape');
                const plain = generateFieldNodeMap(loc, seed, map.level, map.exits ?? [], 'plain');
                const other = generateFieldNodeMap(loc, seed, map.level, map.exits ?? [], trait);
                if (plain.emergency || other.emergency || plain.rows !== other.rows) continue;
                const shapeOf = (layout) => layout.nodes.map(({ row, col, next }) => ({ row, col, next }));
                compared += 1;
                if (JSON.stringify(shapeOf(plain)) === JSON.stringify(shapeOf(other))) same += 1;
            }
        }
    }
    assert.ok(compared >= 400, `비교한 지도 ${compared}`);
    assert.ok(same >= compared * 0.85, `같은 모양 ${same}/${compared}`);
});

/** 자동 걸음 · 노드 단추가 고르는 걸음은 언제나 이어진 바로 위 층 노드다 */
const isLinkedStep = (layout, from, to) => layout.nodes[from].next.includes(to);

test('[걷기] 밟은 노드와 밟은 가장 높은 층 + 1 이하의 노드를 밟는다 · 층 건너뛰기 없음(FREE_WALK_PLAN §2)', () => {
    for (const layout of sampleLayouts('plain').slice(0, 60)) {
        const first = layout.nodes[layout.entrance].next[0];
        const second = layout.nodes[first].next[0];
        for (const visited of [[layout.entrance], [layout.entrance, first], [layout.entrance, first, second]]) {
            const highest = Math.max(...visited.map((id) => layout.nodes[id].row));
            for (const pos of visited) {
                for (const node of layout.nodes) {
                    const allowed = node.id !== pos && node.row <= highest + 1;
                    assert.equal(canStepToFieldNode(layout, { pos, visited }, node.id), allowed, `${pos}에서 ${node.id}(${node.row}층, 밟은 층 ${highest})`);
                }
            }
        }
        assert.equal(canStepToFieldNode(layout, { pos: layout.entrance, visited: [layout.entrance] }, layout.nodes.length + 5), false);
        assert.equal(canReachFieldNode(layout, layout.entrance, layout.summit), true);
        assert.equal(canReachFieldNode(layout, layout.summit, layout.entrance), false);
    }
});

test('[안개] 종류는 밟은 가장 높은 층 + 안개 층까지 · 밟은 노드 · 입구 · 꼭대기 마당만 보인다', () => {
    const [layout] = sampleLayouts('plain');
    const far = middleNodes(layout).find((node) => node.row > BALANCE.FIELD_NODE_FOG_ROWS);
    assert.ok(far, '안개 밖 노드가 있는 지도');
    assert.equal(isFieldNodeKindVisible(layout, layout.entrance, far.id), false);
    assert.equal(isFieldNodeKindVisible(layout, layout.entrance, far.id, [far.id]), true, '밟은 노드는 보인다');
    assert.equal(isFieldNodeKindVisible(layout, layout.entrance, layout.summit), true);
    for (const node of middleNodes(layout).filter((item) => item.row <= BALANCE.FIELD_NODE_FOG_ROWS)) {
        assert.equal(isFieldNodeKindVisible(layout, layout.entrance, node.id), true);
    }
    // 올랐다가 입구로 내려와도 본 것이 다시 가려지지 않는다
    const near = middleNodes(layout).find((node) => node.row === far.row - BALANCE.FIELD_NODE_FOG_ROWS);
    assert.equal(isFieldNodeKindVisible(layout, layout.entrance, far.id, [layout.entrance, near.id]), true);
});

/** 독립 오라클 — 노드에서 꼭대기까지 모든 길을 펼쳐 조우가 가장 많은 길 중 열 순서가 사전순으로 가장 왼쪽인 길(시작 노드 제외) */
const bestEncounterRoute = (layout, from) => {
    const memo = new Map();
    const walk = (id) => {
        if (memo.has(id)) return memo.get(id);
        const node = layout.nodes[id];
        const own = node.kind === 'encounter' ? 1 : 0;
        let best = { encounters: own, cols: [], ids: [] };
        for (const nextId of node.next) {
            const sub = walk(nextId);
            const cand = { encounters: own + sub.encounters, cols: [layout.nodes[nextId].col, ...sub.cols], ids: [nextId, ...sub.ids] };
            const better = best.ids.length === 0 || cand.encounters > best.encounters
                || (cand.encounters === best.encounters && cand.cols.join(',') < best.cols.join(','));
            if (better) best = cand;
        }
        memo.set(id, best);
        return best;
    };
    return walk(from).ids;
};

test('[자동 오르기] 조우가 가장 많은 길(같으면 왼쪽)을 오르고, 그 길의 다음 노드가 상자면 멈추며, 꼭대기에서 멈춘다(원장 §196)', () => {
    for (const trait of ['plain', 'chest']) {
        for (const layout of sampleLayouts(trait)) {
            const { path, stop } = walkNodeAutoClimb(layout, layout.entrance);
            assert.ok(path.every((id) => layout.nodes[id].kind !== 'chest'), '자동 오르기는 상자를 밟지 않는다');
            let pos = layout.entrance;
            for (const id of path) { assert.ok(isLinkedStep(layout, pos, id)); pos = id; }
            const route = bestEncounterRoute(layout, layout.entrance);
            assert.deepEqual(path, route.slice(0, path.length), '걸은 길은 조우 최다 · 왼쪽 길의 앞부분이다');
            if (stop === 'summit') assert.equal(pos, layout.summit);
            else {
                assert.equal(stop, 'chest');
                assert.equal(layout.nodes[route[path.length]].kind, 'chest', '그 길의 다음 노드가 상자일 때만 멈춘다');
            }
            assert.deepEqual(planNodeAutoClimb(layout, layout.summit), { kind: 'stop', reason: 'summit' });
        }
    }
});

test('[자동 오르기] 지금 층만 보는 규칙과 다르다 — 다음 층에 조우가 있어도 길 전체의 조우가 많은 쪽을 오른다', () => {
    // 노드 id는 층 순서다. 입구(0) → 조우(1) · 오솔길(2), 1 → 오솔길(3) → 꼭대기(6), 2 → 조우(4) → 조우(5) → 꼭대기(6)
    const node = (id, kind, row, col, next) => ({ id, kind, row, col, next });
    const layout = {
        entrance: 0,
        summit: 6,
        nodes: [
            node(0, 'entrance', 0, 1, [1, 2]),
            node(1, 'encounter', 1, 0, [3]),
            node(2, 'path', 1, 2, [4]),
            node(3, 'path', 2, 0, [6]),
            node(4, 'encounter', 2, 2, [5]),
            node(5, 'encounter', 3, 2, [6]),
            node(6, 'summit', 4, 1, []),
        ],
    };
    assert.deepEqual(planNodeAutoClimb(layout, 0), { kind: 'step', nodeId: 2 });
    assert.deepEqual(walkNodeAutoClimb(layout, 0), { path: [2, 4, 5, 6], stop: 'summit' });
    // 조우 수가 같으면 왼쪽 — 왼쪽 길 1(조우) → 3(조우) = 2, 오른쪽 길 2 → 4 → 5 = 2
    const tied = { ...layout, nodes: layout.nodes.map((n) => (n.id === 3 ? { ...n, kind: 'encounter' } : n)) };
    assert.deepEqual(planNodeAutoClimb(tied, 0), { kind: 'step', nodeId: 1 });
    const chestAhead = { ...layout, nodes: layout.nodes.map((n) => (n.id === 2 ? { ...n, kind: 'chest' } : n)) };
    // 오른쪽 길(상자 → 조우 → 조우)이 조우 2로 가장 많고 그 다음 노드가 상자다
    assert.deepEqual(planNodeAutoClimb(chestAhead, 0), { kind: 'stop', reason: 'chest' });
});

test('[하루 자동 탐험] 상자 최대 경로는 목표 상자 수를 열고 꼭대기에 닿는다(§6)', () => {
    for (const trait of TRAITS) {
        for (const layout of sampleLayouts(trait)) {
            const route = planNodeChestRoute(layout, layout.entrance);
            assert.equal(route.at(-1), layout.summit);
            let pos = layout.entrance;
            for (const id of route) { assert.ok(isLinkedStep(layout, pos, id)); pos = id; }
            assert.equal(route.filter((id) => layout.nodes[id].kind === 'chest').length, layout.targets.chests);
        }
    }
});

test('[눌러 걷기] 목표 노드까지 오르고, 목표가 아닌 상자는 밟지 않는다 · 닿을 수 없으면 멈춘다', () => {
    for (const layout of sampleLayouts('chest').slice(0, 40)) {
        for (const target of middleNodes(layout).filter((node) => node.row >= 3).map((node) => node.id)) {
            let pos = layout.entrance;
            const walked = [];
            for (let guard = 0; guard < layout.nodes.length; guard += 1) {
                const step = planNodeRouteTo(layout, pos, target);
                if (step.kind === 'stop') { assert.notEqual(step.reason, 'unreachable'); break; }
                assert.ok(isLinkedStep(layout, pos, step.nodeId));
                walked.push(step.nodeId);
                pos = step.nodeId;
            }
            assert.ok(walked.slice(0, -1).every((id) => layout.nodes[id].kind !== 'chest'), '가는 길의 상자는 밟지 않는다');
            if (pos !== target) assert.equal(planNodeRouteTo(layout, pos, target).reason, 'chest');
        }
        const lastRow = middleNodes(layout).filter((node) => node.row === layout.rows);
        const higher = lastRow.at(-1);
        const deadEnd = planNodeRouteTo(layout, higher.id, layout.nodes[layout.entrance].next[0]);
        assert.deepEqual(deadEnd, { kind: 'stop', reason: 'unreachable' }, '아래로는 닿을 수 없다');
    }
});
