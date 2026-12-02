// 측정 소스 지키기 — 배치(`natural-play-batch.mjs`)는 판마다 새 프로세스를 띄우고, 그 프로세스는 작업 트리의 소스를 그때 읽는다.
// 배치가 도는 동안 소스가 바뀌면 그 몇 초 사이에 뜬 판만 다른 코드로 돌고, 결과에는 아무 표시도 남지 않는다.
// 원장 §196.2의 "같은 코드 · 같은 시드가 실행마다 달랐다"가 그것이었다 — 결함 주입 시험이 `fieldNodeWalk.ts`를 몇 초씩 바꿨다
// 되돌린 사이에 뜬 세 판이 주입 1 · 2 · 3을 하나씩 읽었다(각각 주입 코드로 다시 돌린 결과와 바이트 동일, 원장 §197).
// 드라이버 자체는 결정론이다. 그래서 여기서는 "배치가 도는 동안 측정이 읽는 소스가 바뀌었는가"만 판정한다.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** 측정이 읽는 소스 — 게임 코드 · 드라이버 · 한 판 진입점 · 모듈 해석 설정. 저장소 루트 기준 경로(파일 또는 디렉터리). */
export const MEASURED_SOURCE_ROOTS = Object.freeze(['src', 'scripts/naturalPlay', 'scripts/natural-play.mjs', 'package.json', 'tsconfig.json']);

/** Finder가 디렉터리를 열기만 해도 만드는 파일 — 소스가 아니다. */
const IGNORED_BASENAMES = new Set(['.DS_Store']);
const isIgnored = (rel) => IGNORED_BASENAMES.has(path.basename(rel));

const toPosix = (rel) => rel.split(path.sep).join('/');
const hashFile = (abs) => {
    try {
        return crypto.createHash('sha1').update(fs.readFileSync(abs)).digest('hex');
    } catch {
        return undefined; // 없거나(지워짐 · 잠깐 생긴 임시 파일) 디렉터리
    }
};

const listFiles = (repoRoot, rel) => {
    const abs = path.join(repoRoot, rel);
    const stat = fs.statSync(abs, { throwIfNoEntry: false });
    if (!stat) return [];
    if (stat.isFile()) return [rel];
    return fs.readdirSync(abs, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => toPosix(path.relative(repoRoot, path.join(entry.parentPath, entry.name))));
};

/** 소스 파일마다 내용 해시 — 경로(저장소 루트 기준, `/`) → sha1. */
export const hashSourceFiles = (repoRoot, roots = MEASURED_SOURCE_ROOTS) => {
    const hashes = new Map();
    for (const root of roots) {
        for (const rel of listFiles(repoRoot, root)) {
            if (isIgnored(rel)) continue;
            const hash = hashFile(path.join(repoRoot, rel));
            if (hash !== undefined) hashes.set(rel, hash);
        }
    }
    return hashes;
};

/** 소스 전체의 지문 — 파일 집합과 내용이 같으면 같다. */
export const digestSources = (hashes) => {
    const hash = crypto.createHash('sha256');
    for (const rel of [...hashes.keys()].sort()) hash.update(`${rel}\0${hashes.get(rel)}\n`);
    return hash.digest('hex');
};

/**
 * 소스가 시작 때(`hashes`)와 달라지면 `onChange(rel)`을 부른다. 바뀐 파일을 이벤트가 온 그 자리에서 읽어 비교하므로
 * 몇 초 만에 되돌린 편집(결함 주입)도 잡는다. 내용이 같은 쓰기(`touch` · 같은 내용 저장)는 변화가 아니다.
 * 반환값은 감시를 끄는 함수다. 감시를 못 거는 환경이면 던진다 — 조용히 넘어가면 이 가드가 공허해진다.
 */
export const watchSources = (repoRoot, hashes, onChange, roots = MEASURED_SOURCE_ROOTS) => {
    const check = (rel) => {
        if (isIgnored(rel)) return;
        if (hashFile(path.join(repoRoot, rel)) !== hashes.get(rel)) onChange(rel);
    };
    const watchers = [];
    for (const root of roots) {
        const abs = path.join(repoRoot, root);
        const stat = fs.statSync(abs, { throwIfNoEntry: false });
        if (!stat) continue;
        if (stat.isFile()) {
            watchers.push(fs.watch(abs, () => check(root)));
            continue;
        }
        watchers.push(fs.watch(abs, { recursive: true }, (event, filename) => {
            if (filename) check(toPosix(path.join(root, filename.toString())));
            else if (digestSources(hashSourceFiles(repoRoot, [root])) !== digestSources(new Map([...hashes].filter(([rel]) => rel === root || rel.startsWith(`${root}/`))))) onChange(root);
        }));
    }
    return () => { for (const watcher of watchers) watcher.close(); };
};
