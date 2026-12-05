import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Translate } from '../types';
import { ChevronIcon, CloseIcon } from './Icons';

export function Notice({ error, loading, retry, t }: { error?: string; loading?: boolean; retry?: () => void; t: Translate }) {
  if (loading) {
    return (
      <div className="empty" role="status">
        <span className="spinner" />
        {t('加载中…', 'Loading…')}
      </div>
    );
  }
  if (error) {
    return (
      <div className="notice error" role="alert">
        <span>{error}</span>
        {retry && <button onClick={retry}>{t('重试', 'Retry')}</button>}
      </div>
    );
  }
  return null;
}

export function Copy({ value, t }: { value: string; t: Translate }) {
  const [status, setStatus] = useState('');
  return (
    <button
      title={t('复制完整内容', 'Copy full content')}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setStatus(t('已复制', 'Copied'));
        } catch {
          setStatus(t('复制失败，请手动选择文本', 'Copy failed; select text manually'));
        }
      }}
    >
      {status || t('复制', 'Copy')}
    </button>
  );
}

export function JsonTree({ value, name = 'JSON' }: { value: unknown; name?: string }) {
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(100);
  if (value === null || typeof value !== 'object') {
    return (
      <div className="json-leaf">
        <b>{name}: </b>
        <span>{JSON.stringify(value)}</span>
      </div>
    );
  }
  const entries = Object.entries(value);
  return (
    <div className="json-tree">
      <button className="json-toggle" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <ChevronIcon open={open} />
        <span>{name}</span>
        <span className="muted tabular">
          {Array.isArray(value) ? '[]' : '{}'} {entries.length}
        </span>
      </button>
      {open && (
        <div className="json-children">
          {entries.slice(0, count).map(([key, val]) => (
            <JsonTree key={key} name={key} value={val} />
          ))}
          {count < entries.length && <button onClick={() => setCount((n) => n + 100)}>+100</button>}
        </div>
      )}
    </div>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const focused = document.activeElement as HTMLElement;
    ref.current?.showModal();
    return () => {
      focused?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close">
          <CloseIcon />
        </button>
      </header>
      {children}
    </dialog>
  );
}

export function useConfirm(t: Translate) {
  const [pending, setPending] = useState<{ message: string; resolve: (result: boolean) => void } | null>(null);
  const finish = (result: boolean) => {
    pending?.resolve(result);
    setPending(null);
  };
  return {
    confirm: (message: string) => new Promise<boolean>((resolve) => setPending({ message, resolve })),
    dialog: pending && (
      <Modal title={t('确认操作', 'Confirm')} onClose={() => finish(false)}>
        <p>{pending.message}</p>
        <footer>
          <button onClick={() => finish(false)}>{t('取消', 'Cancel')}</button>
          <button className="primary" onClick={() => finish(true)}>
            {t('继续', 'Continue')}
          </button>
        </footer>
      </Modal>
    ),
  };
}
