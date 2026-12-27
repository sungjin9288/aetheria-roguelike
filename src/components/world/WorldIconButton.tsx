import type { ReactNode } from 'react';

interface WorldIconButtonProps {
    testId: string;
    command: 'auto' | 'map' | 'bag';
    label: string;
    onClick: () => void;
    children: ReactNode;
    /** 묶음을 여는 단추 — 열린 묶음의 id, 닫혀 있으면 null */
    menu?: { readonly openId: string | null };
    running?: boolean;
    disabled?: boolean;
}

/** 넓은 지도 화면에 늘 보이는 그림 단추(48px) — 이름은 낭독기와 길게 누른 설명이 말한다. */
const WorldIconButton = ({ testId, command, label, onClick, children, menu, running = false, disabled = false }: WorldIconButtonProps) => (
    <button
        type="button"
        data-testid={testId}
        data-world-command={command}
        aria-label={label}
        title={label}
        aria-expanded={menu ? menu.openId !== null : undefined}
        aria-controls={menu?.openId ?? undefined}
        disabled={disabled}
        onClick={onClick}
        className={`ae-world-icon${running ? ' is-running' : ''}`}
    >
        {children}
    </button>
);

export default WorldIconButton;
