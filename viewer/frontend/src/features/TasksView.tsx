import { useState } from 'react';
import type { SessionModel, Task, TaskState, Translate } from '../types';
import { assertTaskRanges, datasetPayload, edited, taskConversations, withBoundary } from '../core/tasks';
import { post, useOperation, apiUrl } from '../core/api';
import { download, downloadJson } from '../core/format';
import { JsonTree, Notice } from '../components/Common';

export function TasksView({
  model,
  state,
  update,
  base,
  t,
  confirm,
  onSelect,
}: {
  model: SessionModel;
  state: TaskState;
  update: (s: TaskState) => void;
  base: string;
  t: Translate;
  confirm: (s: string) => Promise<boolean>;
  onSelect: (id: string) => void;
}) {
  const [selected, setSelected] = useState('');
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [title, setTitle] = useState('');
  const operation = useOperation();
  const [localError, setLocalError] = useState('');

  const task = state.tasks.find((item) => item.taskId === selected);
  const convs = task ? taskConversations(task, model) : [];
  const mutate = (tasks: Task[]) => {
    assertTaskRanges(tasks, model);
    update(edited(state, tasks));
  };
  const changeTask = (next: Task) => mutate(state.tasks.map((item) => (item.taskId === next.taskId ? next : item)));
  const run = (fn: () => void) => {
    if (operation.busy) return;
    setLocalError('');
    try {
      fn();
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : String(e));
    }
  };

  const create = () => {
    const a = model.byConversation.get(first);
    const b = model.byConversation.get(last || first);
    if (!a || !b) throw new Error(t('请选择起止对话', 'Select start and end conversations'));
    const next: Task = {
      taskId: 'task-' + crypto.randomUUID(),
      title: title.trim() || a.title,
      taskType: 'unknown',
      status: 'unevaluated',
      startEventId: a.start,
      endEventId: b.end,
    };
    const nextState = state.tasks.length ? state : { ...state, source: 'manual' as const };
    const tasks = [...state.tasks, next];
    assertTaskRanges(tasks, model);
    update(edited(nextState, tasks));
    setSelected(next.taskId);
    setTitle('');
  };

  const split = () => {
    if (!task) return;
    const point = convs.findIndex((c) => c.id === first);
    if (point <= 0) throw new Error(t('请在任务内部选择拆分点', 'Choose a conversation inside the task'));
    const index = state.tasks.indexOf(task);
    const left = withBoundary(task, convs[0], convs[point - 1]);
    const right = withBoundary({ ...task, taskId: 'task-' + crypto.randomUUID(), title: task.title + ' (2)' }, convs[point], convs.at(-1)!);
    mutate([...state.tasks.slice(0, index), left, right, ...state.tasks.slice(index + 1)]);
  };

  const merge = () => {
    if (!task) return;
    const index = state.tasks.indexOf(task);
    const next = state.tasks[index + 1];
    if (!next) return;
    mutate([
      ...state.tasks.slice(0, index),
      {
        ...task,
        endEventId: next.endEventId,
        boundaryReasons: [...(task.boundaryReasons || []), ...(next.boundaryReasons || [])],
        evidence: Object.fromEntries(
          [...new Set([...Object.keys(task.evidence || {}), ...Object.keys(next.evidence || {})])].map((key) => [
            key,
            [...new Set([...(task.evidence?.[key] || []), ...(next.evidence?.[key] || [])])],
          ]),
        ),
        finalClaim: next.finalClaim || task.finalClaim,
      },
      ...state.tasks.slice(index + 2),
    ]);
  };

  const boundary = (side: 'start' | 'end') => {
    if (!task) return;
    const c = model.byConversation.get(side === 'start' ? first : last || first);
    if (!c) throw new Error(t('请选择对话', 'Select a conversation'));
    changeTask({ ...task, [side === 'start' ? 'startEventId' : 'endEventId']: side === 'start' ? c.start : c.end });
  };

  const move = (direction: -1 | 1) => {
    if (!task) return;
    const index = state.tasks.indexOf(task);
    const neighbor = state.tasks[index + direction];
    if (!neighbor || convs.length < 2) {
      throw new Error(t('需要相邻任务，且当前任务至少有两段对话', 'An adjacent task and at least two conversations are required'));
    }
    const adjacent = taskConversations(neighbor, model);
    if (!adjacent.length) return;
    const next = state.tasks.slice();
    next[index] = direction === -1 ? withBoundary(task, convs[1], convs.at(-1)!) : withBoundary(task, convs[0], convs.at(-2)!);
    next[index + direction] =
      direction === -1 ? withBoundary(neighbor, adjacent[0], convs[0]) : withBoundary(neighbor, convs.at(-1)!, adjacent.at(-1)!);
    mutate(next);
  };

  const statusTone = state.dirty ? 'warning' : state.dataset ? 'success' : state.tasks.length ? 'accent' : '';

  return (
    <section className="feature scroll">
      <div className="task-toolbar-primary">
        <div className="toolbar">
          <h2>{t('任务切分', 'Task segmentation')}</h2>
          <span className={'status-text ' + statusTone}>
            {state.dirty
              ? t('未确认修改', 'Unconfirmed edits')
              : state.dataset
                ? t('已保存到 Dataset', 'Saved to Dataset')
                : state.tasks.length
                  ? t('内存预览', 'Memory preview')
                  : t('尚未切分', 'Not segmented')}
          </span>
        </div>
        <button
          disabled={!state.tasks.length || state.dirty || operation.busy}
          className="primary"
          onClick={() =>
            operation.run(async () => {
              const result = await post(base, '/api/save-task-dataset', datasetPayload(model.id, state, false));
              update({ ...state, dataset: result });
            })
          }
        >
          {t('保存 Dataset', 'Save Dataset')}
        </button>
      </div>

      <div className="task-toolbar-actions">
        <div className="segmented" role="group" aria-label={t('切分方式', 'Segmentation mode')}>
          <button
            disabled={operation.busy}
            onClick={() =>
              operation.run(async () => {
                if (
                  state.tasks.length &&
                  !(await confirm(
                    t('自动切分将替换当前任务预览。继续？', 'Replace the current task preview with automatic segmentation?'),
                  ))
                ) {
                  return;
                }
                const data = await post(base, '/api/task-segments', { sessionId: model.id });
                update({
                  ...state,
                  tasks: data.tasks,
                  saved: data.tasks,
                  history: [],
                  source: 'auto',
                  dirty: false,
                  editing: false,
                  dataset: undefined,
                  segmentation: data,
                });
              })
            }
          >
            {t('自动切分', 'Auto segment')}
          </button>
          <button className={state.editing ? 'active' : ''} onClick={() => update({ ...state, editing: !state.editing })}>
            {state.editing ? t('退出编辑', 'Exit editing') : t('手动创建 / 编辑', 'Create / edit')}
          </button>
        </div>

        <button
          disabled={!state.history.length}
          onClick={() => {
            const tasks = state.history.at(-1)!;
            update({ ...state, tasks, history: state.history.slice(0, -1), dirty: tasks !== state.saved, dataset: undefined });
          }}
        >
          {t('撤销一步', 'Undo')}
        </button>
        <button disabled={!state.dirty} onClick={() => run(() => update({ ...state, saved: state.tasks, dirty: false }))}>
          {t('确认内存预览', 'Confirm preview')}
        </button>
        <button
          disabled={!state.dirty}
          onClick={() =>
            operation.run(async () => {
              if (await confirm(t('放弃未确认修改？', 'Discard unconfirmed edits?'))) {
                update({ ...state, tasks: state.saved, dirty: false, history: [] });
              }
            })
          }
        >
          {t('放弃修改', 'Discard')}
        </button>
        <button
          disabled={!state.tasks.length || state.dirty || operation.busy}
          onClick={() =>
            operation.run(async () => {
              if (state.dataset?.downloadUrl) {
                download(apiUrl(base, state.dataset.downloadUrl));
                return;
              }
              const result = await post(base, '/api/save-task-dataset', datasetPayload(model.id, state, true));
              update({ ...state, dataset: result });
              download(apiUrl(base, result.downloadUrl));
            })
          }
        >
          {t('保存并下载', 'Save & download')}
        </button>
        <button disabled={!state.tasks.length} onClick={() => downloadJson({ sessionId: model.id, tasks: state.tasks }, 'task-trace.json')}>
          {t('导出边界 JSON', 'Export boundaries')}
        </button>
      </div>

      <p className="task-hint">
        {t(
          '任务预览只保留在当前页面内存中；刷新会丢失。保存 Dataset 才会写入磁盘。',
          'Task previews stay in page memory and are lost on reload. Save Dataset to write them to disk.',
        )}
      </p>
      <Notice error={operation.error || localError} loading={operation.busy} t={t} />
      {state.dataset && (
        <div className="notice success">
          {t('已保存', 'Saved')} · {state.dataset.datasetPath}
        </div>
      )}

      {state.editing && (
        <div className="surface-block editor">
          <h3>{t('以对话为边界编辑', 'Edit conversation boundaries')}</h3>
          <div className="toolbar">
            <label>
              {t('起点 / 拆分点', 'Start / split point')}
              <select value={first} onChange={(e) => setFirst(e.target.value)}>
                <option value="">{t('选择对话', 'Select conversation')}</option>
                {model.conversations.map((c, i) => (
                  <option key={c.id} value={c.id}>
                    {i + 1}. {c.title.slice(0, 60)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('终点', 'End')}
              <select value={last} onChange={(e) => setLast(e.target.value)}>
                <option value="">{t('同起点', 'Same as start')}</option>
                {model.conversations.map((c, i) => (
                  <option key={c.id} value={c.id}>
                    {i + 1}. {c.title.slice(0, 60)}
                  </option>
                ))}
              </select>
            </label>
            <input placeholder={t('新任务名称', 'New task title')} value={title} onChange={(e) => setTitle(e.target.value)} />
            <button onClick={() => run(create)}>{t('创建任务', 'Create task')}</button>
          </div>
          {task && (
            <div className="toolbar">
              <button onClick={() => run(() => boundary('start'))}>{t('设置当前任务起点', 'Set task start')}</button>
              <button onClick={() => run(() => boundary('end'))}>{t('设置当前任务终点', 'Set task end')}</button>
              <button onClick={() => run(split)}>{t('在起点拆分', 'Split at start selection')}</button>
              <button onClick={() => run(merge)}>{t('与下一任务合并', 'Merge next')}</button>
              <button onClick={() => run(() => move(-1))}>{t('首段移至上一任务', 'Move first to previous')}</button>
              <button onClick={() => run(() => move(1))}>{t('末段移至下一任务', 'Move last to next')}</button>
              <button
                className="danger"
                onClick={() =>
                  operation.run(async () => {
                    if (await confirm(t('删除此任务边界？原始事件不会删除。', 'Delete this boundary? Raw events are retained.'))) {
                      mutate(state.tasks.filter((item) => item !== task));
                    }
                  })
                }
              >
                {t('删除任务', 'Delete task')}
              </button>
            </div>
          )}
        </div>
      )}

      <div className="task-grid">
        {state.tasks.map((item, i) => (
          <article key={item.taskId} className={'surface-block ' + (selected === item.taskId ? 'selected' : '')}>
            <button className="task-title" onClick={() => setSelected(item.taskId)}>
              <span className="task-index">{i + 1}.</span>
              {item.title}
            </button>
            <div className="task-meta">
              {item.taskType} · {item.status}
              {item.isAmbiguous ? ' · ?' : ''}
            </div>
            {state.editing && selected === item.taskId && (
              <div className="toolbar">
                <input
                  aria-label={t('任务名称', 'Task title')}
                  defaultValue={item.title}
                  key={item.taskId + item.title}
                  onBlur={(e) => {
                    if (e.target.value.trim() !== item.title) {
                      run(() => changeTask({ ...item, title: e.target.value.trim() || item.title }));
                    }
                  }}
                />
                <select value={item.taskType} onChange={(e) => run(() => changeTask({ ...item, taskType: e.target.value }))}>
                  {[...new Set([item.taskType, 'unknown', 'coding', 'debugging', 'testing', 'refactoring', 'documentation'])].map((type) => (
                    <option key={type}>{type}</option>
                  ))}
                </select>
              </div>
            )}
            <div className="toolbar">
              <button onClick={() => onSelect(item.startEventId)}>{t('起点证据', 'Start evidence')}</button>
              {item.endEventId && <button onClick={() => onSelect(item.endEventId!)}>{t('终点证据', 'End evidence')}</button>}
            </div>
            {item.finalClaim && (
              <details>
                <summary>{t('Agent 最终声明（未经独立验证）', 'Agent final claim (not independently verified)')}</summary>
                <p>{item.finalClaim}</p>
              </details>
            )}
            <JsonTree
              value={Object.fromEntries(Object.entries(item.fileWeights || {}).sort((a, b) => Number(b[1]) - Number(a[1])))}
              name={t('文件权重', 'File weights')}
            />
            <JsonTree value={item.evidence || {}} name={t('证据', 'Evidence')} />
            <JsonTree value={item.boundaryReasons || []} name={t('边界依据', 'Boundary reasons')} />
          </article>
        ))}
      </div>

      {state.segmentation?.debugBoundaries && (
        <JsonTree value={state.segmentation.debugBoundaries} name={t('切分调试依据', 'Segmentation diagnostics')} />
      )}
      {!state.tasks.length && !operation.busy && (
        <div className="empty">{t('自动切分，或选择起止对话创建第一个任务。', 'Auto segment or select conversations to create the first task.')}</div>
      )}
    </section>
  );
}
