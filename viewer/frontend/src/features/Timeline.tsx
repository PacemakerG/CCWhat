import { useMemo, useState } from 'react';
import { useResource } from '../core/api';
import { VirtualList } from '../components/VirtualList';
import { Notice, JsonTree } from '../components/Common';
import { ChevronIcon, CloseIcon } from '../components/Icons';
import type { Raw, SessionModel, Translate } from '../types';

export function Timeline({ base, model, t, onSelect }: { base: string; model: SessionModel; t: Translate; onSelect: (id: string) => void }) {
  const resource = useResource<Raw>(base, '/api/session-gantt/' + encodeURIComponent(model.id));
  const [selected, setSelected] = useState<Raw | null>(null);
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const nodes: Raw[] = resource.data?.nodes || [];

  const visible = useMemo<Raw[]>(() => {
    const hidden = new Set<number>();
    return nodes.flatMap((node, index) => {
      if (hidden.has(node.parentIdx) || collapsed.has(node.parentIdx)) {
        hidden.add(index);
        return [];
      }
      return [{ ...node, _index: index }];
    });
  }, [nodes, collapsed]);

  const start = resource.data?.sessionStartMs || 0;
  const end = resource.data?.sessionMaxMs || 0;
  const span = Math.max(1, end - start);
  const toolId = selected?.content?.tool_use_id;
  const event = selected
    ? model.byId.get((selected.type === 'tool_result' ? 'tool_result:' : 'tool_call:') + toolId) ||
      model.byId.get(selected.uuid) ||
      model.byId.get(selected.event_id)
    : undefined;
  const nodeId = selected
    ? ['tool_use', 'tool_result'].includes(selected.type)
      ? selected.type + '-' + toolId
      : (selected.type === 'user' ? 'user_input' : selected.type) + '-' + (selected.uuid || selected.index)
    : '';
  const detail = useResource<Raw>(
    base,
    selected && !selected.normalized && !['thinking', 'system', 'session_header'].includes(selected.type)
      ? '/api/session-entry/' + encodeURIComponent(model.id) + '/' + encodeURIComponent(nodeId)
      : null,
  );

  return (
    <section className="feature fill">
      <div className="toolbar">
        <h2>{t('执行时间线', 'Execution timeline')}</h2>
        <span className="inline-count">{((end - start) / 1000).toFixed(1)}s</span>
        <button onClick={resource.reload}>{t('刷新', 'Refresh')}</button>
        <button onClick={() => setCollapsed(new Set())}>{t('展开全部', 'Expand all')}</button>
      </div>
      <Notice {...resource} retry={resource.reload} t={t} />
      <div className="timeline-stage">
        <VirtualList
          items={visible}
          label={t('时间线', 'Timeline')}
          rowHeight={56}
          render={(node) => {
            const rawX = (((node.startMs || start) - start) / span) * 100;
            const x = Math.max(0, Math.min(98.8, rawX));
            const width = Math.max(0.8, Math.min(100 - x, ((node.durationMs || 0) / span) * 100));
            return (
              <div className={'timeline-row ' + (node._index === selected?._index ? 'selected' : '')}>
                <button className="timeline-label" style={{ paddingLeft: 8 + (node.depth || 0) * 14 }} onClick={() => setSelected(node)}>
                  <span className="row-content">
                    <strong>{node.title || node.type}</strong>
                    <small>
                      {node.type} · {(node.durationMs / 1000).toFixed(2)}s
                    </small>
                  </span>
                </button>
                {node.childIdxs?.length > 0 && (
                  <button
                    className="timeline-toggle"
                    aria-expanded={!collapsed.has(node._index)}
                    aria-label={t('折叠子节点', 'Toggle children')}
                    onClick={() =>
                      setCollapsed((old) => {
                        const next = new Set(old);
                        next.has(node._index) ? next.delete(node._index) : next.add(node._index);
                        return next;
                      })
                    }
                  >
                    <ChevronIcon open={!collapsed.has(node._index)} />
                  </button>
                )}
                <button
                  className={'time-track type-' + (node.type || 'default')}
                  onClick={() => setSelected(node)}
                  aria-label={node.title || node.type}
                >
                  <i style={{ left: x + '%', width: width + '%' }} />
                </button>
              </div>
            );
          }}
        />
      </div>
      {selected && (
        <div className="timeline-evidence">
          <div className="toolbar">
            <h3>{selected.title || selected.type}</h3>
            {event && <button onClick={() => onSelect(event.id)}>{t('定位原始事件', 'Open raw event')}</button>}
            <button className="icon-btn" onClick={() => setSelected(null)} aria-label={t('关闭时间线详情', 'Close timeline detail')}>
              <CloseIcon />
            </button>
          </div>
          <Notice {...detail} retry={detail.reload} t={t} />
          <JsonTree value={detail.data || selected} name={t('时间线原始证据', 'Raw timeline evidence')} />
        </div>
      )}
    </section>
  );
}
