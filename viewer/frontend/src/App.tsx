import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Locale, Theme, Raw, Route, Page, TaskState } from './types';
import { parseRoute, routeHash } from './core/route';
import { useResource } from './core/api';
import { buildSession, resolveEvent } from './core/session';
import { emptyTasks } from './core/tasks';
import { Notice, JsonTree, useConfirm } from './components/Common';
import { Inspector } from './components/Inspector';
import { BrandMark, CloseIcon, MenuIcon, MoonIcon, PageIcon, RefreshIcon, SearchIcon, SunIcon } from './components/Icons';
import { SessionView } from './features/SessionView';
import { TasksView } from './features/TasksView';
import { Search } from './features/Search';
import { RenameDialog } from './features/Rename';
import { ExportDialog } from './features/Export';

const RequestsView = lazy(() => import('./features/RequestsView').then((m) => ({ default: m.RequestsView })));
const DiffView = lazy(() => import('./features/DiffView').then((m) => ({ default: m.DiffView })));
const Timeline = lazy(() => import('./features/Timeline').then((m) => ({ default: m.Timeline })));
const Diagnostics = lazy(() => import('./features/Analysis').then((m) => ({ default: m.Diagnostics })));
const ReportDialog = lazy(() => import('./features/Analysis').then((m) => ({ default: m.ReportDialog })));

function preference(key: string, fallback: string) {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

type NavEntry = [Page, string, string];

const primaryPages: NavEntry[] = [
  ['sessions', '会话轨迹', 'Session'],
  ['tasks', '任务', 'Tasks'],
  ['overview', '概览', 'Overview'],
  ['timeline', '时间线', 'Timeline'],
];

const evidencePages: NavEntry[] = [
  ['reqresp', '请求与响应', 'Req / Resp'],
  ['differential', '差异比较', 'Diff'],
  ['diagnostics', '证据诊断', 'Diagnostics'],
];

export default function App() {
  const [route, setRoute] = useState(() => parseRoute(location));
  const [base, setBase] = useState('');
  const [baseDraft, setBaseDraft] = useState('');
  const [theme, setTheme] = useState<Theme>(() =>
    preference('ccwhat-theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') === 'dark' ? 'dark' : 'light',
  );
  const [locale, setLocale] = useState<Locale>(() => (preference('ccwhat-locale', 'zh') === 'en' ? 'en' : 'zh'));
  const t = useCallback((zh: string, en: string) => (locale === 'zh' ? zh : en), [locale]);
  const { confirm, dialog } = useConfirm(t);
  const [tasks, setTasks] = useState<Record<string, TaskState>>({});
  const [reports, setReports] = useState<Record<string, Raw>>({});
  const [project, setProject] = useState('');
  const [modal, setModal] = useState('');
  const [navOpen, setNavOpen] = useState(false);
  const [width, setWidth] = useState(420);
  const [notice, setNotice] = useState('');

  const projects = useResource<Raw[]>(base, '/api/projects');
  const recording = useResource<Raw>(base, '/api/recording/status');
  const session = useResource<Raw>(base, route.session ? '/api/session/' + encodeURIComponent(route.session) : null);
  const model = useMemo(() => (session.data ? buildSession(session.data) : null), [session.data]);
  const taskState = tasks[route.session] || emptyTasks();
  const selected = model && route.event ? resolveEvent(model, route.event) : undefined;
  const latest = useRef({ route, tasks });
  latest.current = { route, tasks };

  const navigate = async (next: Partial<Route>) => {
    const value = { ...route, ...next };
    if (
      value.session !== route.session &&
      taskState.dirty &&
      !(await confirm(
        t('当前会话有未确认修改，切换后仍保留在内存中。继续？', 'This session has unconfirmed edits, retained in memory. Switch?'),
      ))
    ) {
      return;
    }
    location.hash = routeHash(value);
    setNavOpen(false);
    setNotice('');
  };

  useEffect(() => {
    if (!location.hash) history.replaceState(null, '', location.pathname + routeHash(route));
    const change = () => {
      setRoute(parseRoute(location));
      setModal('');
      setNotice('');
    };
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (Object.values(latest.current.tasks).some((s) => s.dirty)) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        setModal('search');
      }
      if (e.key === 'Escape' && !document.activeElement?.closest('dialog')) void navigate({ event: '' });
    };
    window.addEventListener('beforeunload', warn);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('keydown', key);
    };
  }, [route, taskState.dirty]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
    try {
      localStorage.setItem('ccwhat-theme', theme);
      localStorage.setItem('ccwhat-locale', locale);
    } catch {}
  }, [theme, locale]);

  useEffect(() => {
    const listener = (event: StorageEvent) => {
      if (event.key === 'ccwhat-theme') setTheme(event.newValue === 'dark' ? 'dark' : 'light');
      if (event.key === 'ccwhat-locale') setLocale(event.newValue === 'en' ? 'en' : 'zh');
    };
    window.addEventListener('storage', listener);
    return () => window.removeEventListener('storage', listener);
  }, []);

  const allSessions = useMemo(
    () =>
      (projects.data || []).flatMap((p) =>
        (p.sessions || []).map((s: Raw | string) =>
          typeof s === 'string' ? { id: s, projectDir: p.projectDir } : { ...s, id: s.id || s.sessionId, projectDir: p.projectDir },
        ),
      ),
    [projects.data],
  );
  const selectedProject = allSessions.find((s) => s.id === route.session)?.projectDir || project || projects.data?.[0]?.projectDir || '';
  const sessions = allSessions.filter((s) => s.projectDir === selectedProject);
  const selectedSession = allSessions.find((s) => s.id === route.session);
  const recentSessions = useMemo(() => allSessions.slice(0, 6), [allSessions]);

  const onSelect = (id: string) => {
    const found = model ? resolveEvent(model, id) : undefined;
    if (!found) {
      setNotice(t('该证据无法在当前会话中定位。', 'This evidence could not be located in the current session.'));
      return;
    }
    void navigate({ page: 'sessions', event: found.id });
  };

  const updateTasks = (state: TaskState) => setTasks((previous) => ({ ...previous, [route.session]: state }));

  const beginResize = (event: React.PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    const start = event.clientX;
    const initial = width;
    const move = (e: PointerEvent) => setWidth(Math.max(300, Math.min(720, initial + start - e.clientX)));
    const element = event.currentTarget;
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', () => element.removeEventListener('pointermove', move), { once: true });
    element.addEventListener('pointercancel', () => element.removeEventListener('pointermove', move), { once: true });
  };

  const renderNavButton = ([page, zh, en]: NavEntry) => (
    <button key={page} className={route.page === page ? 'active' : ''} onClick={() => void navigate({ page })}>
      <span className="nav-icon">
        <PageIcon page={page} />
      </span>
      <span>{t(zh, en)}</span>
      {page === 'tasks' && taskState.tasks.length > 0 && <small>{taskState.tasks.length}</small>}
    </button>
  );

  const sessionTitle =
    model?.raw.title || selectedSession?.title || selectedSession?.displayName || route.session || t('选择一个会话开始', 'Choose a session to begin');

  return (
    <div className="workbench" style={{ '--inspector-width': width + 'px' } as CSSProperties}>
      <header className="topbar">
        <button className="nav-toggle icon-btn" onClick={() => setNavOpen((v) => !v)} aria-label={t('导航', 'Navigation')}>
          <MenuIcon />
        </button>

        <a className="brand" href="#/sessions">
          <BrandMark />
          <span className="brand-text">ccwhat</span>
          <span className="brand-agent">{model?.raw.agent || 'AgentLens'}</span>
        </a>

        <div className="topbar-selectors">
          <select
            aria-label={t('项目', 'Project')}
            title={selectedProject}
            value={selectedProject}
            onChange={(e) => {
              setProject(e.target.value);
              void navigate({ session: '', event: '' });
            }}
          >
            <option value="">{t('选择项目', 'Select project')}</option>
            {projects.data?.map((p) => (
              <option key={p.projectDir} value={p.projectDir}>
                {p.projectDir}
              </option>
            ))}
          </select>

          <select
            aria-label="Session"
            value={route.session}
            onChange={(e) => void navigate({ session: e.target.value, event: '', date: '' })}
          >
            <option value="">{t('选择会话', 'Select session')}</option>
            {route.session && !sessions.some((s) => s.id === route.session) && <option value={route.session}>{route.session}</option>}
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title || s.displayName || s.id}
              </option>
            ))}
          </select>
        </div>

        <button className="search-trigger" onClick={() => setModal('search')} aria-label={t('搜索任务、事件与证据', 'Search tasks, events, evidence')}>
          <span className="search-trigger-label">
            <SearchIcon />
            <span>{t('搜索任务、事件与证据…', 'Search tasks, events, evidence…')}</span>
          </span>
          <kbd>Ctrl K</kbd>
        </button>

        <div className="topbar-utils">
          <span
            className={'recording ' + (recording.data?.configValid ? 'ready' : '')}
            title={recording.error || t('录制配置状态，不代表当前流量', 'Recording configuration; not live traffic')}
          >
            <span className="recording-dot" aria-hidden="true" />
            {recording.loading ? '…' : recording.data?.configValid ? t('录制配置就绪', 'Recording configured') : t('录制未配置', 'Not configured')}
          </span>
          <span className="topbar-divider" aria-hidden="true" />
          <button
            className="icon-btn"
            title={t('刷新项目与录制状态', 'Refresh projects and recording status')}
            aria-label={t('刷新项目与录制状态', 'Refresh projects and recording status')}
            onClick={() => {
              projects.reload();
              recording.reload();
            }}
          >
            <RefreshIcon />
          </button>
          <button className="icon-btn" aria-label={t('切换主题', 'Toggle theme')} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
            {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
          </button>
          <button className="quiet locale-btn" onClick={() => setLocale(locale === 'zh' ? 'en' : 'zh')}>
            {locale === 'zh' ? 'EN' : '中文'}
          </button>
        </div>
      </header>

      <div className="app-body">
        <div className={'sidebar-backdrop ' + (navOpen ? 'open' : '')} onClick={() => setNavOpen(false)} aria-hidden="true" />
        <nav className={'sidebar ' + (navOpen ? 'open' : '')} aria-label={t('主导航', 'Main navigation')}>
          <div className="nav-group">{primaryPages.map(renderNavButton)}</div>
          <div className="nav-group">{evidencePages.map(renderNavButton)}</div>
          <div className="nav-group nav-bottom">{renderNavButton(['settings', '设置', 'Settings'])}</div>
        </nav>

        <main>
          <div className="session-bar">
            <div className="session-heading">
              <h1>{sessionTitle}</h1>
              {model && (
                <div className="session-subline">
                  {model.raw.agent || 'agent'} · {model.conversations.length} {t('对话', 'conversations')} · {model.events.length}{' '}
                  {t('事件', 'events')}
                </div>
              )}
            </div>
            {route.session && (
              <div className="toolbar">
                <button disabled={!model} onClick={() => session.reload()}>
                  {t('刷新', 'Refresh')}
                </button>
                <button disabled={!model} onClick={() => setModal('report')}>
                  {t('分析报告', 'Analyze')}
                </button>
                <button disabled={!model} onClick={() => setModal('export')}>
                  {t('导出', 'Export')}
                </button>
                {(model?.raw.canRenameSession || selectedSession?.canRenameSession) && (
                  <button onClick={() => setModal('rename')}>{t('重命名', 'Rename')}</button>
                )}
              </div>
            )}
          </div>

          <Notice error={projects.error} retry={projects.reload} t={t} />
          {notice && (
            <div className="notice" role="status">
              <span>{notice}</span>
              <button className="icon-btn" onClick={() => setNotice('')} aria-label={t('关闭提示', 'Dismiss notice')}>
                <CloseIcon />
              </button>
            </div>
          )}
          {route.event && model && !selected && (
            <div className="notice">
              {t('链接中的事件已不可用，仍可浏览当前会话。', 'The linked event is unavailable; the session remains accessible.')}
            </div>
          )}

          <div className="workspace-content">
            <div className="main-view">
              <Suspense fallback={<Notice loading t={t} />}>
                {route.page === 'settings' ? (
                  <section className="feature scroll">
                    <div className="settings-stack">
                      <div className="toolbar">
                        <h2>{t('设置', 'Settings')}</h2>
                      </div>
                      <div className="surface-block">
                        <h3>API URL</h3>
                        <form
                          className="toolbar"
                          onSubmit={(e) => {
                            e.preventDefault();
                            try {
                              const url = baseDraft ? new URL(baseDraft) : null;
                              if (url && !['http:', 'https:'].includes(url.protocol)) throw new Error();
                              setBase(url ? url.href.replace(/\/$/, '') : '');
                              setNotice('');
                            } catch {
                              setNotice(t('请输入有效的 HTTP(S) 地址', 'Enter a valid HTTP(S) URL'));
                            }
                          }}
                        >
                          <input
                            aria-label="API URL"
                            type="url"
                            value={baseDraft}
                            placeholder={location.origin}
                            onChange={(e) => setBaseDraft(e.target.value)}
                          />
                          <button className="primary">{t('应用', 'Apply')}</button>
                        </form>
                      </div>
                      <div className="surface-block">
                        <h3>{t('录制状态', 'Recording status')}</h3>
                        <Notice {...recording} retry={recording.reload} t={t} />
                        <JsonTree value={recording.data} />
                      </div>
                    </div>
                  </section>
                ) : !route.session ? (
                  <div className="feature scroll">
                    <div className="welcome">
                      <h2>{t('每一步，都有迹可循。', 'Every step, backed by evidence.')}</h2>
                      <p>
                        {t(
                          '选择项目与会话，直接查看 Agent 的执行轨迹、工具调用、上下文差异与模型原始请求。',
                          'Select a project and session to inspect execution traces, tool calls, context diffs, and raw model requests.',
                        )}
                      </p>

                      {recentSessions.length > 0 && (
                        <div className="recent-sessions">
                          <div className="recent-header">
                            <span>{t('最近会话', 'Recent sessions')}</span>
                            <span className="muted tabular">
                              {allSessions.length} {t('个会话', 'sessions')}
                            </span>
                          </div>
                          {recentSessions.map((item) => (
                            <button
                              key={item.projectDir + ':' + item.id}
                              className="recent-item"
                              onClick={() => {
                                setProject(item.projectDir);
                                void navigate({ session: item.id, event: '', date: '', page: 'sessions' });
                              }}
                            >
                              <span className="recent-item-title">{item.title || item.displayName || item.id}</span>
                              <span className="recent-item-project">{item.projectDir}</span>
                            </button>
                          ))}
                        </div>
                      )}

                      <div className="welcome-grid">
                        <div className="welcome-col">
                          <h3>{t('追踪执行轨迹', 'Inspect execution traces')}</h3>
                          <p>
                            {t(
                              '按任务、对话与工具调用分层展开，实时核对每一次文件读取与命令执行。',
                              'Follow tasks, conversations, and tool calls step by step with raw payloads intact.',
                            )}
                          </p>
                        </div>
                        <div className="welcome-col">
                          <h3>{t('整理任务边界', 'Organize task boundaries')}</h3>
                          <p>
                            {t(
                              '自动切分或手动校准任务边界，导出结构化 Dataset 用于评测与回溯。',
                              'Segment and refine task boundaries, then save structured datasets for evaluation.',
                            )}
                          </p>
                        </div>
                        <div className="welcome-col">
                          <h3>{t('回放与核验证据', 'Replay and verify evidence')}</h3>
                          <p>
                            {t(
                              '对比相邻 Turn 变化、编辑并回放模型请求，或在证据图中定位偏差节点。',
                              'Compare turn diffs, replay edited requests, and inspect graph diagnosis evidence.',
                            )}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : session.loading || session.error ? (
                  <Notice {...session} retry={session.reload} t={t} />
                ) : model ? (
                  <>
                    {route.page === 'sessions' && (
                      <SessionView key={model.id} model={model} t={t} tasks={taskState} selected={selected?.id || ''} onSelect={onSelect} />
                    )}
                    {route.page === 'tasks' && (
                      <TasksView
                        key={model.id}
                        base={base}
                        model={model}
                        state={taskState}
                        update={updateTasks}
                        t={t}
                        confirm={confirm}
                        onSelect={onSelect}
                      />
                    )}
                    {route.page === 'overview' && (
                      <section className="feature scroll">
                        <h2>{t('会话概览', 'Session overview')}</h2>
                        <div className="stats">
                          {(
                            [
                              [model.events.length, t('事件', 'Events')],
                              [model.conversations.length, t('对话', 'Conversations')],
                              [taskState.tasks.length, t('任务', 'Tasks')],
                              [new Set(model.events.map((e) => e.agent)).size, 'Agents'],
                            ] as [number, string][]
                          ).map(([value, label]) => (
                            <div className="stat-cell" key={label}>
                              <strong>{value}</strong>
                              <span>{label}</span>
                            </div>
                          ))}
                        </div>
                        <div className="surface-block">
                          <h3>{t('工具与用量', 'Tools & usage')}</h3>
                          <JsonTree value={[...new Set(model.events.map((e) => e.toolName).filter(Boolean))]} name={t('调用工具', 'Tools called')} />
                          <JsonTree value={model.raw.meta || model.raw.usage || {}} name={t('元数据', 'Metadata')} />
                        </div>
                      </section>
                    )}
                    {route.page === 'timeline' && <Timeline key={model.id} base={base} model={model} t={t} onSelect={onSelect} />}
                    {route.page === 'reqresp' && (
                      <RequestsView
                        key={model.id}
                        base={base}
                        session={model.id}
                        date={route.date}
                        q={route.q}
                        t={t}
                        onDate={(date) => void navigate({ date })}
                      />
                    )}
                    {route.page === 'differential' && <DiffView key={model.id} model={model} selected={selected?.id || ''} t={t} />}
                    {route.page === 'diagnostics' && (
                      <Diagnostics
                        key={model.id + route.change}
                        base={base}
                        model={model}
                        t={t}
                        theme={theme}
                        locale={locale}
                        change={route.change}
                        onChange={(change) => void navigate({ change })}
                        onSelect={onSelect}
                      />
                    )}
                  </>
                ) : null}
              </Suspense>
            </div>

            {selected && route.page === 'sessions' && (
              <>
                <div
                  className="splitter"
                  role="separator"
                  aria-label={t('调整证据面板宽度', 'Resize inspector')}
                  aria-orientation="vertical"
                  aria-valuenow={width}
                  tabIndex={0}
                  onPointerDown={beginResize}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowLeft') setWidth((w) => Math.min(720, w + 20));
                    if (e.key === 'ArrowRight') setWidth((w) => Math.max(300, w - 20));
                  }}
                />
                <Inspector
                  key={selected.id}
                  event={selected}
                  base={base}
                  session={route.session}
                  t={t}
                  onClose={() => void navigate({ event: '' })}
                  onRequests={() => void navigate({ page: 'reqresp' })}
                />
              </>
            )}
          </div>

          <footer className="statusbar">
            <span>
              {model
                ? (model.raw.agent || 'agent') + ' · ' + model.events.length + ' ' + t('事件', 'events')
                : t('本地会话查看器', 'Local session viewer')}
            </span>
            <span className={taskState.dirty ? 'statusbar-dirty' : ''}>
              {taskState.dirty ? t('未确认的任务编辑', 'Unconfirmed task edits') : t('原始事件只读', 'Raw events are read-only')}
            </span>
          </footer>
        </main>
      </div>

      {dialog}
      {modal === 'search' && (
        <Search
          base={base}
          session={route.session}
          project={selectedProject}
          initialQuery={route.q}
          t={t}
          tasks={tasks}
          onClose={() => setModal('')}
          onNavigate={(sessionId, event) => void navigate({ session: sessionId, event, page: 'sessions' })}
        />
      )}
      {modal === 'export' && (
        <ExportDialog base={base} session={route.session} sessions={sessions} t={t} onClose={() => setModal('')} />
      )}
      {modal === 'report' && (
        <Suspense fallback={null}>
          <ReportDialog
            key={route.session}
            base={base}
            session={route.session}
            t={t}
            report={reports[route.session]}
            setReport={(report) => setReports((old) => ({ ...old, [route.session]: report }))}
            onClose={() => setModal('')}
          />
        </Suspense>
      )}
      {modal === 'rename' && (
        <RenameDialog
          key={route.session}
          base={base}
          session={route.session}
          title={model?.raw.title || selectedSession?.title || ''}
          t={t}
          onClose={() => setModal('')}
          onSaved={(sid) => {
            projects.reload();
            if (latest.current.route.session === sid) {
              setModal('');
              session.reload();
            }
          }}
        />
      )}
    </div>
  );
}
