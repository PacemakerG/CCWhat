import { useMemo, useState } from 'react';
import type { SessionModel, Translate } from '../types';
import { turnFields, type Slot } from '../core/turnFields';
import { TextDiff } from '../components/TextDiff';

export function DiffView({ model, t, selected }: { model: SessionModel; t: Translate; selected: string }) {
  const [before, setBefore] = useState('');
  const [after, setAfter] = useState(selected || model.events.at(-1)?.id || '');
  const [mode, setMode] = useState('previous');
  const [slot, setSlot] = useState<Slot>('text');
  const current = model.byId.get(after);
  const index = model.events.findIndex((e) => e.id === after);
  const previous = model.events
    .slice(0, index)
    .filter((e) => e.agent === current?.agent && (mode !== 'sameKind' || e.kind === current?.kind))
    .at(-1);
  const baseline = before || previous?.id || '';
  const oldFields = useMemo(() => turnFields(model.byId.get(baseline)), [model, baseline]);
  const newFields = useMemo(() => turnFields(current), [current]);
  const oldText = oldFields[slot];
  const newText = newFields[slot];

  return (
    <section className="feature fill">
      <div className="toolbar">
        <h2>Turn Diff</h2>
        <select
          aria-label={t('默认基线模式', 'Default baseline mode')}
          value={mode}
          onChange={(e) => {
            setMode(e.target.value);
            setBefore('');
          }}
        >
          <option value="previous">{t('前一 Turn', 'Previous turn')}</option>
          <option value="sameKind">{t('前一同类 Turn', 'Previous same-kind turn')}</option>
        </select>
        <select aria-label={t('基线', 'Baseline')} value={before} onChange={(e) => setBefore(e.target.value)}>
          <option value="">{t('自动选择基线', 'Automatic baseline')}</option>
          {model.events.map((e) => (
            <option key={e.id} value={e.id}>
              {e.id} · {e.text.slice(0, 45)}
            </option>
          ))}
        </select>
        <span className="muted">→</span>
        <select aria-label={t('比较事件', 'Comparison event')} value={after} onChange={(e) => setAfter(e.target.value)}>
          {model.events.map((e) => (
            <option key={e.id} value={e.id}>
              {e.id} · {e.text.slice(0, 45)}
            </option>
          ))}
        </select>
      </div>
      <div className="diff-stage">
        <div className="tabs">
          {(['thinking', 'text', 'toolCall', 'toolResult'] as Slot[]).map((key, i) => (
            <button key={key} className={slot === key ? 'active' : ''} onClick={() => setSlot(key)}>
              {t(['思考', '文本', '工具调用', '工具结果'][i], ['Thinking', 'Text', 'Tool call', 'Tool result'][i])}{' '}
              {oldFields[key] === newFields[key] ? '=' : !oldFields[key] ? '+' : !newFields[key] ? '−' : '±'}
            </button>
          ))}
        </div>
        <TextDiff before={oldText} after={newText} t={t} />
      </div>
    </section>
  );
}
