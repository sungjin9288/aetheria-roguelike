import { act, createElement } from 'react';

/**
 * 훅을 실제로 돌린다(이펙트 · 다시 그리기 · 타이머까지) — 화면에 아무것도 그리지 않는 부품을 `react-dom/client`로 올린다.
 * 저장소에는 DOM 도구(jsdom 등)가 없고 `renderStatic`은 이펙트를 돌리지 않는다. 여기의 가짜 창은 React가 뿌리를 세우는 데 필요한 만큼뿐이라,
 * DOM 요소를 만지는 훅에는 쓸 수 없다.
 */
const quiet = () => undefined;

const installWindow = () => {
    const saved = Object.fromEntries(['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
    const document = { nodeType: 9, addEventListener: quiet, removeEventListener: quiet, querySelector: () => null, activeElement: null, body: null };
    const window = {
        document, HTMLIFrameElement: class {}, event: undefined, addEventListener: quiet, removeEventListener: quiet,
        setTimeout: (run, ms) => setTimeout(() => act(run), ms), clearTimeout,
        setInterval: (run, ms) => setInterval(() => act(run), ms), clearInterval,
    };
    document.defaultView = window;
    Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
    return {
        document,
        restore: () => Object.entries(saved).forEach(([key, descriptor]) => {
            if (descriptor) Object.defineProperty(globalThis, key, descriptor);
            else delete globalThis[key];
        }),
    };
};

/** `useIt(props)`를 올린다 — `value()`는 마지막으로 그린 반환값이다. 끝나면 `unmount()`를 부른다 */
export const mountHook = async (useIt, props) => {
    const { document, restore } = installWindow();
    const { createRoot } = await import('react-dom/client');
    const container = { nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: document, addEventListener: quiet, removeEventListener: quiet, textContent: '' };
    const root = createRoot(container);
    let value;
    const Host = (input) => {
        value = useIt(input);
        return null;
    };
    const render = (next) => act(() => root.render(createElement(Host, next)));
    await render(props);
    return {
        value: () => value,
        render,
        run: (work) => act(work),
        unmount: async () => {
            await act(() => root.unmount());
            restore();
        },
    };
};
