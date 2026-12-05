import { useMemo, useState } from 'react';
import type { Raw, TaskState, Translate } from '../types';
import { mergeSearchResults } from '../core/search';
import { useResource } from '../core/api';
import { VirtualList } from '../components/VirtualList';
import { Notice, Modal } from '../components/Common';

export function Search({
  base,
  session,
  project,
  initialQuery,
  t,
  onClose,
  onNavigate,
  tasks,
}: {
  base: string;
  session: string;
  project: string;
  initialQuery: string;
  t: Translate;
  onClose: () => void;
  onNavigate: (sid: string, event: string) => void;
  tasks: Record<string, TaskState>;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [scope, setScope] = useState('current_session');
  const [search, setSearch] = useState<{ q: string; scope: string } | null>(
    initialQuery.length >= 2 ? { q: initialQuery, scope: 'current_session' } : null,
  );
  const [types, setTypes] = useState(['task', 'turn', 'event', 'session']);
  const params = search ? new URLSearchParams({ q: search.q, scope: search.scope, session, project, limit: '200' }) : null;
  const result = useResource<Raw>(base, params ? '/api/search?' + params : null);

  const rows = useMemo(() => {
    const local = search
      ? Object.entries(tasks)
          .filter(([sid]) => search.scope !== 'current_session' || sid === session)
          .flatMap(([sid, state]) =>
            state.tasks
              .filter((task) => JSON.stringify(task).toLowerCase().includes(search.q.toLowerCase()))
              .map((task) => ({
                type: 'task',
                sessionId: sid,
                eventId: task.startEventId,
                title: task.title,
                snippet: task.title,
                taskId: task.taskId,
              })),
          )
      : [];
    // Local previews are only authoritative in the currently selected session.
    return mergeSearchResults(result.data?.results || [], local.filter((item) => item.sessionId === session)).filter((item) =>
      types.includes(item.type),
    );
  }, [result.data, search, tasks, session, types]);

  return (
    <Modal title={t('搜索执行证据', 'Search execution evidence')} onClose={onClose}>
      <form
        className="toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          if (query.trim().length >= 2) setSearch({ q: query.trim(), scope });
        }}
      >
        <input
          autoFocus
          aria-label={t('搜索词', 'Search query')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('至少两个字符', 'At least two characters')}
        />
        <select aria-label={t('搜索范围', 'Search scope')} value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="current_session">{t('当前会话', 'Current session')}</option>
          <option value="current_project">{t('当前项目', 'Current project')}</option>
          <option value="all_projects">{t('全部项目', 'All projects')}</option>
        </select>
        <button disabled={query.trim().length < 2} className="primary">
          {t('搜索', 'Search')}
        </button>
        <button type="button" onClick={() => setSearch(null)}>
          {t('清空 / 停止', 'Clear / stop')}
        </button>
      </form>
      <div className="toolbar">
        {['task', 'turn', 'event', 'session'].map((type) => (
          <label key={type}>
            <input
              type="checkbox"
              checked={types.includes(type)}
              onChange={(e) => setTypes(e.target.checked ? [...types, type] : types.filter((v) => v !== type))}
            />
            {type}
          </label>
        ))}
      </div>
      <Notice {...result} retry={result.reload} t={t} />
      {result.data?.truncated && <p className="notice">{t('结果已截断，请缩小搜索范围。', 'Results truncated; narrow your search.')}</p>}
      {(result.data?.warnings || []).map((w: Raw, i: number) => (
        <p className="notice" key={i}>
          {w.message}
        </p>
      ))}
      <div className="search-results">
        <VirtualList
          items={rows}
          label={t('搜索结果', 'Search results')}
          rowHeight={72}
          render={(item) => (
            <button
              className="trace-row"
              onClick={() => {
                onNavigate(item.sessionId, item.navigationEventId || item.eventId || item.startEventId || item.turnId || '');
                onClose();
              }}
            >
              <span className="row-content">
                <strong>{item.snippet || item.title || item.sessionId}</strong>
                <small>
                  {item.type} · {item.projectDir} · {item.sessionId}
                </small>
              </span>
            </button>
          )}
        />
      </div>
      {!result.loading && search && !rows.length && <p className="muted">{t('没有匹配结果', 'No matching results')}</p>}
    </Modal>
  );
}
