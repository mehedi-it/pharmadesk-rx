import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

const ROUTE_BY_ALT_DIGIT: Record<string, string> = {
  '1': '/',
  '2': '/pos',
  '3': '/medicines',
  '4': '/purchase',
  '5': '/alerts',
  '6': '/ledgers',
  '7': '/reports',
  '8': '/settings',
  '9': '/login',
};

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
}

export function focusMainSearch(): boolean {
  const el =
    document.querySelector<HTMLInputElement>('[data-search-input="true"]') ||
    document.querySelector<HTMLInputElement>('input[type="search"]');
  if (el) {
    el.focus();
    el.select();
    return true;
  }
  return false;
}

export function useGlobalKeyboardShortcuts(onToggleHelp: () => void) {
  const navigate = useNavigate();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const typing = isTypingTarget(e.target);

      // F1 or ? (when not typing) -> Shortcuts Cheat Sheet
      if (e.key === 'F1' || (e.key === '?' && !typing)) {
        e.preventDefault();
        onToggleHelp();
        return;
      }

      // Alt + 1..9 -> Direct route navigation
      if (e.altKey && !e.ctrlKey && !e.metaKey && ROUTE_BY_ALT_DIGIT[e.key]) {
        e.preventDefault();
        navigate(ROUTE_BY_ALT_DIGIT[e.key]);
        return;
      }

      // Ctrl+K or / (when not typing) -> Focus main search input
      if ((e.ctrlKey && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing)) {
        e.preventDefault();
        focusMainSearch();
        return;
      }

      // Escape -> Dispatch global escape event for modals/drawers/search clear
      if (e.key === 'Escape') {
        window.dispatchEvent(new CustomEvent('pharmadesk:escape'));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [navigate, onToggleHelp]);
}
