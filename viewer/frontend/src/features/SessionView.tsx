import { useMemo, useState } from 'react';
import type { SessionModel, Translate, TaskState, TraceEvent } from '../types';
import { VirtualList } from '../components/VirtualList';
import { ChevronIcon, EventIcon } from '../components/Icons';
import { taskConversations } from '../core/tasks';

type Row = {
  key: string;
  kind: 'task' | 'conversation' | 'event';
  title: string;
  subtitle: string;
  depth: number;
  event?: TraceEvent;
  open?: boolean;
  toggle?: () => void;
};

export function SessionView({
  model,
  t,
  tasks,
  selected,
  onSelect,
}: {
  model: SessionModel;
  t: Translate;
  tasks: TaskState;
  selected: string;
  onSelect: (id: string) => void;
}) {
  const [debug, setDebug] = useState(false);
  const [filter, setFilter] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [agent, setAgent] = useState('all');

  const toggle = (id: string) =>
    setExpanded((s) => {
      const next = new Set(s);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  const rows = useMemo(() => {
    const result: Row[] = [];
    const addConversation = (conv: (typeof model.conversations)[number], depth: number) => {
      if (agent !== 'all' && agent !== conv.agent && !conv.events.some((e) => e.id === selected)) return;
      const visible = conv.events.filter(
        (e) =>
          e.id === selected ||
          ((debug || !['system', 'reasoning', 'progress', 'unknown'].includes(e.kind)) &&
            (!filter || e.text.toLowerCase().includes(filter.toLowerCase()))),
      );
      if (!visible.length) return;
      const open = expanded.has(conv.id) || Boolean(filter) || conv.events.some((e) => e.id === selected);
      result.push({
        key: conv.id,
        kind: 'conversation',
        title: conv.title,
        subtitle: conv.agent + ' · ' + visible.length + ' ' + t('步', 'steps'),
        depth,
        open,
        toggle: () => toggle(conv.id),
      });
      if (open) {
        visible.forEach((event) =>
          result.push({
            key: event.id,
            kind: 'event',
            title: event.text || event.kind,
            subtitle: [event.toolName || event.role, event.kind].join(' · '),
            depth: depth + 1,
            event,
          }),
        );
      }
    };

    const assigned = new Set<string>();
    for (const task of tasks.tasks) {
      const convs = taskConversations(task, model);
      const open = !expanded.has('closed:' + task.taskId) || convs.some((c) => c.events.some((e) => e.id === selected));
      result.push({
        key: task.taskId,
        kind: 'task',
        title: task.title,
        subtitle: task.taskType,
        depth: 0,
        open,
        toggle: () => toggle('closed:' + task.taskId),
      });
      for (const c of convs) {
        assigned.add(c.id);
        if (open) addConversation(c, 1);
      }
    }
    model.conversations.filter((c) => !assigned.has(c.id)).forEach((c) => addConversation(c, 0));
    return result;
  }, [model, tasks.tasks, debug, filter, expanded, agent, selected, t]);

  return (
    <section className="feature trace-feature fill">
      <div className="toolbar">
        <h2>{t('执行轨迹', 'Execution trace')}</h2>
        <span className="inline-count">
          {model.events.length} {t('条事件', 'events')}
        </span>
        <input
          aria-label={t('过滤事件', 'Filter events')}
          placeholder={t('筛选当前轨迹…', 'Filter this trace…')}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <select aria-label="Agent" value={agent} onChange={(e) => setAgent(e.target.value)}>
          <option value="all">{t('全部 Agent', 'All agents')}</option>
          {[...new Set(model.events.map((e) => e.agent))].map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
        <div className="segmented" role="group" aria-label={t('展开或折叠对话', 'Expand or collapse conversations')}>
          <button onClick={() => setExpanded(new Set(model.conversations.map((c) => c.id)))}>{t('展开全部', 'Expand all')}</button>
          <button onClick={() => setExpanded(new Set(tasks.tasks.map((task) => 'closed:' + task.taskId)))}>
            {t('折叠全部', 'Collapse all')}
          </button>
        </div>
        <label className="toggle-switch">
          <input type="checkbox" checked={debug} onChange={(e) => setDebug(e.target.checked)} />
          <span>{t('调试事件', 'Debug events')}</span>
        </label>
      </div>
      <VirtualList
        items={rows}
        label={t('轨迹列表', 'Trace list')}
        rowHeight={62}
        selectedIndex={rows.findIndex((r) => r.event?.id === selected)}
        render={(row) => {
          const iconTone =
            row.kind === 'event'
              ? row.event?.role === 'user' && row.event?.kind === 'message'
                ? ' kind-user'
                : ' kind-' + (row.event?.kind || 'system')
              : '';
          return (
            <button
              className={'trace-row ' + row.kind + (row.event?.id === selected ? ' selected' : '')}
              style={{ paddingLeft: 20 + row.depth * 22 }}
              onClick={() => (row.event ? onSelect(row.event.id) : row.toggle?.())}
              aria-expanded={row.kind !== 'event' ? row.open : undefined}
            >
              <span className={'row-icon' + iconTone}>
                {row.kind === 'event' ? <EventIcon kind={row.event?.kind || 'system'} role={row.event?.role} /> : <ChevronIcon open={row.open} />}
              </span>
              <span className="row-content">
                <strong>{row.title}</strong>
                <small>{row.subtitle}</small>
              </span>
            </button>
          );
        }}
      />
      {!rows.length && <div className="empty">{t('没有匹配事件', 'No matching events')}</div>}
    </section>
  );
}
